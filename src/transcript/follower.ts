import { stat } from 'node:fs/promises'
import { Branches } from './branches.ts'
import { compactedTokens, contextTokens, createEntryReader, isHumanPrompt, parseLine, smallerGap } from './parse.ts'
import { readLines } from './reader.ts'
import type { Context, Entry, RenderedEntry } from './types.ts'

export type FollowerEvent =
  | { type: 'append' | 'reset'; entries: RenderedEntry[] }
  | { type: 'remove'; ids: string[] }
  | ({ type: 'context' } & Context)
type Listener = (event: FollowerEvent) => void
type Render = (entry: Entry, seq: number) => Promise<RenderedEntry>
interface Item {
  record: string
  entry: RenderedEntry
}

const IDLE_DISPOSE_MS = 120_000
const SETTLE_POLL_MS = 20

export class Follower {
  private items: Item[] = []
  private shown: RenderedEntry[] = []
  private usage: ({ record: string } & Context)[] = []
  private overhead = 0
  private compacted = 0
  private context: Context = { tokens: 0, estimated: false }
  private readonly branches = new Branches()
  // Prompts you typed, as opposed to tool results, interrupt markers and other user records.
  private readonly typed = new Set<string>()
  // Prompts taken off the page because Claude Code handed them back to its input box. Kept by the pool, per file.
  private readonly withdrawn: Set<string>
  private read = createEntryReader()
  private offset = 0
  private seq = 0
  private busy = false
  private poller: NodeJS.Timeout | undefined
  private idle: NodeJS.Timeout | undefined
  private readonly listeners = new Set<Listener>()
  private readonly ready: Promise<unknown>
  readonly path: string
  private readonly render: Render
  private readonly pollMs: number
  private readonly onIdle: () => void

  constructor(path: string, render: Render, pollMs: number, onIdle: () => void, withdrawn = new Set<string>()) {
    this.path = path
    this.withdrawn = withdrawn
    this.render = render
    this.pollMs = pollMs
    this.onIdle = onIdle
    this.ready = this.pump()
    this.idle = setTimeout(this.onIdle, IDLE_DISPOSE_MS)
  }

  async snapshot(): Promise<{ entries: RenderedEntry[]; context: Context }> {
    await this.ready
    return { entries: this.shown.slice(), context: this.context }
  }

  async markdown(ids: string[]): Promise<Record<string, string>> {
    await this.ready
    const wanted = new Set(ids)
    return Object.fromEntries(this.shown.filter((entry) => wanted.has(entry.id)).map((entry) => [entry.id, entry.markdown]))
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    clearTimeout(this.idle)
    this.poller ??= setInterval(() => void this.tick(), this.pollMs)
    return () => {
      if (!this.listeners.delete(listener) || this.listeners.size) return
      clearInterval(this.poller)
      this.poller = undefined
      this.idle = setTimeout(this.onIdle, IDLE_DISPOSE_MS)
    }
  }

  dispose(): void {
    clearInterval(this.poller)
    clearTimeout(this.idle)
    this.listeners.clear()
  }

  // The prompt the conversation ends on, when it is one you typed: what Claude Code puts back in its input box when it is
  // stopped before it replies. It writes nothing more then, so the prompt is still the newest turn in the file.
  async lastPrompt(): Promise<{ record: string; text: string } | null> {
    await this.ready
    while (this.busy) await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS))
    await this.tick()
    const leaf = this.branches.leafId
    if (!leaf || !this.typed.has(leaf) || this.withdrawn.has(leaf)) return null
    const item = this.items.findLast((each) => each.record === leaf && each.entry.kind === 'prompt')
    return item ? { record: leaf, text: item.entry.markdown } : null
  }

  // Takes a prompt off the page. Once you send the next one, the transcript itself leaves it on a dead branch.
  withdraw(record: string): void {
    this.withdrawn.add(record)
    const before = this.shown
    this.shown = this.visible()
    for (const event of changes(before, this.shown)) for (const listener of this.listeners) listener(event)
  }

  private visible(): RenderedEntry[] {
    const live = this.branches.live()
    return this.items.filter((item) => live(item.record) && !this.withdrawn.has(item.record)).map((item) => item.entry)
  }

  private async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await this.ready
      for (const event of await this.pump()) for (const listener of this.listeners) listener(event)
    } catch {
      return
    } finally {
      this.busy = false
    }
  }

  private async pump(): Promise<FollowerEvent[]> {
    const { size } = await stat(this.path)
    const truncated = size < this.offset
    if (truncated) {
      this.offset = 0
      this.items = []
      this.usage = []
      this.overhead = 0
      this.compacted = 0
      this.branches.clear()
      this.typed.clear()
      this.read = createEntryReader()
    }
    if (size === this.offset && !truncated) return []
    const read: { record: string; entry: Entry; seq: number }[] = []
    this.offset = await readLines(this.path, this.offset, (line) => {
      const record = parseLine(line)
      if (!record) return
      this.branches.add(record)
      if (record.uuid && isHumanPrompt(record)) this.typed.add(record.uuid)
      for (const entry of this.read(record)) read.push({ record: record.uuid ?? '', entry, seq: this.seq++ })
      const compacted = compactedTokens(record)
      if (compacted) {
        this.compacted = compacted
        this.usage.push({ record: record.uuid ?? '', tokens: compacted + this.overhead, estimated: true })
      }
      const tokens = contextTokens(record)
      if (tokens) {
        if (this.compacted >= 0) this.overhead = smallerGap(this.overhead, tokens - this.compacted)
        this.compacted = -1
        this.usage.push({ record: record.uuid ?? '', tokens, estimated: false })
      }
    })
    // Entries render after the read, because drawing a diagram is asynchronous. They render together and keep their order.
    const rendered = await Promise.all(read.map(async ({ record, entry, seq }) => ({ record, entry: await this.render(entry, seq) })))
    for (const item of rendered) this.items.push(item)
    const before = this.shown
    const live = this.branches.live()
    this.shown = this.visible()
    const events: FollowerEvent[] = truncated ? [{ type: 'reset', entries: this.shown.slice() }] : changes(before, this.shown)
    const latest = this.usage.findLast((item) => live(item.record))
    const context = { tokens: latest?.tokens ?? 0, estimated: latest?.estimated ?? false }
    if (context.tokens !== this.context.tokens || context.estimated !== this.context.estimated) {
      this.context = context
      events.push({ type: 'context', ...context })
    }
    return events
  }
}

function changes(before: RenderedEntry[], after: RenderedEntry[]): FollowerEvent[] {
  const kept = new Set(after.map((entry) => entry.id))
  const known = new Set(before.map((entry) => entry.id))
  const removed = before.filter((entry) => !kept.has(entry.id)).map((entry) => entry.id)
  const added = after.filter((entry) => !known.has(entry.id))
  const lastSeq = before.at(-1)?.seq ?? -1
  if (added.some((entry) => entry.seq <= lastSeq)) return [{ type: 'reset', entries: after.slice() }]
  const events: FollowerEvent[] = []
  if (removed.length) events.push({ type: 'remove', ids: removed })
  if (added.length) events.push({ type: 'append', entries: added })
  return events
}

export class FollowerPool {
  private readonly followers = new Map<string, Follower>()
  private readonly render: Render
  private readonly pollMs: number
  private readonly withdrawn = new Map<string, Set<string>>()

  constructor(render: Render, pollMs: number) {
    this.render = render
    this.pollMs = pollMs
  }

  acquire(path: string): Follower {
    const existing = this.followers.get(path)
    if (existing) return existing
    if (!this.withdrawn.has(path)) this.withdrawn.set(path, new Set())
    const follower = new Follower(
      path,
      this.render,
      this.pollMs,
      () => {
        follower.dispose()
        this.followers.delete(path)
      },
      this.withdrawn.get(path),
    )
    this.followers.set(path, follower)
    return follower
  }
}
