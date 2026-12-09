import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { processLookup, type ProcessLookup } from '../processes.ts'

export const VIEWER_ENTRYPOINT = 'sdk-ts'

export interface OpenSession {
  pid: number
  status: string
  entrypoint: string
  tmux: string
}

interface RegistryEntry {
  pid?: number
  sessionId?: string
  procStart?: string | number
  status?: string
  entrypoint?: string
  tmux?: string
}

export interface EntryCheck {
  entry?: OpenSession
  reason: string
  unreadable: boolean
}

interface LiveEntry {
  entry?: RegistryEntry
  reason: string
  unreadable: boolean
}

export async function openSessions(registryDir: string): Promise<Map<string, OpenSession[]>> {
  const names = await readdir(registryDir).catch(() => [])
  const files = names.filter((name) => name.endsWith('.json'))
  const lookup = files.length ? await processLookup() : undefined
  const checks = lookup ? await Promise.all(files.map((name) => liveEntry(path.join(registryDir, name), lookup))) : []
  const open = new Map<string, OpenSession[]>()
  for (const { entry } of checks) {
    if (!entry?.sessionId) continue
    const list = open.get(entry.sessionId) ?? []
    list.push(toOpen(entry))
    open.set(entry.sessionId, list)
  }
  return open
}

export async function checkEntry(registryDir: string, pid: number, sessionId: string): Promise<EntryCheck> {
  const { entry, reason, unreadable } = await liveEntry(path.join(registryDir, `${pid}.json`), await processLookup())
  if (!entry) return { reason, unreadable }
  if (entry.sessionId !== sessionId) return { reason: `process ${pid} now runs session ${entry.sessionId ?? 'unknown'}`, unreadable: false }
  return { entry: toOpen(entry), reason: '', unreadable: false }
}

function toOpen(entry: RegistryEntry): OpenSession {
  return { pid: entry.pid ?? 0, status: entry.status ?? 'unknown', entrypoint: entry.entrypoint ?? '', tmux: entry.tmux ?? '' }
}

async function liveEntry(file: string, lookup: ProcessLookup): Promise<LiveEntry> {
  const text = await readFile(file, 'utf8').catch(() => undefined)
  if (text === undefined) return { reason: `${path.basename(file)} is gone from the session registry`, unreadable: false }
  let entry: RegistryEntry
  try {
    entry = JSON.parse(text) as RegistryEntry
  } catch {
    return { reason: `${path.basename(file)} in the session registry could not be parsed (${text.length} bytes)`, unreadable: true }
  }
  if (!entry?.pid) return { reason: `${path.basename(file)} names no process`, unreadable: false }
  const info = await lookup(entry.pid)
  if (!info) return { reason: `process ${entry.pid} is not running`, unreadable: false }
  if (!info.claude) return { reason: `process ${entry.pid} is not Claude Code`, unreadable: false }
  if (entry.procStart != null && info.started !== undefined && info.started !== String(entry.procStart)) {
    return { reason: `process ${entry.pid} started again as another program`, unreadable: false }
  }
  return { entry, reason: '', unreadable: false }
}
