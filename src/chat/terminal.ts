import path from 'node:path'
import type { Config } from '../config.ts'
import { logEvent } from '../log.ts'
import { processLookup } from '../processes.ts'
import { tmuxRunner, type TmuxRun } from '../tmux-web/run.ts'
import { checkEntry } from '../transcript/open.ts'
import type { ChatLink, ChatState, ChatStatus, Decision, LinkOptions } from './types.ts'

interface TerminalOptions extends LinkOptions {
  config: Config
  pid: number
  pane: string
  // Runs tmux against the server that holds the pane: tmux-web's, or by default your own tmux server.
  run?: TmuxRun
  // Set when the pane belongs to tmux-web: its session name and the command that attaches a terminal to it.
  terminal?: string
  attach?: string
  // Set when Claude's external editor is the page's own (see page-editor.sh): the tmux buffer it takes the message from.
  editorBuffer?: string
}

const POLL_MS = 1500
const ENTER_DELAY_MS = 200
const EDITOR_POLL_MS = 50
const EDITOR_TIMEOUT_MS = 5000
const EXIT_TIMEOUT_MS = 10_000
const STOP_POLL_MS = 200
const STOP_TIMEOUT_MS = 5000
const UNREADABLE_POLLS = 3
const BUFFER = 'code-web-companion'
const PAGE_EDITOR = path.join(import.meta.dirname, 'page-editor.sh')
export const EDITOR_BUFFER_KEY = 'CODE_WEB_BUFFER'
const PANE_FORMAT = '#{pane_pid} #{window_panes} #{pane_index} window #{session_name}:#{window_index} "#{window_name}"'
const PANE_INFO = /^(\d+) (\d+) (\d+) (.*)$/
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f]/g
const STATES: Record<string, ChatState> = { busy: 'working', waiting: 'waiting', idle: 'idle' }

export function paneOf(tmuxField: string): string {
  const pane = tmuxField.slice(tmuxField.lastIndexOf('.') + 1)
  return /^%\d+$/.test(pane) ? pane : ''
}

// Variables that make the page's helper Claude's external editor in a session the page starts. Your own editor
// (VISUAL, else EDITOR) is kept for the helper to open when no message is waiting. Claude Code splits the editor
// command on spaces, so a clone whose path has a space keeps your editor, and messages are pasted instead.
export function editorEnvironment(shell: Record<string, string>, config: Config, session: string): Record<string, string> {
  if (/\s/.test(PAGE_EDITOR)) return {}
  return {
    VISUAL: PAGE_EDITOR,
    CODE_WEB_EDITOR: shell.VISUAL || shell.EDITOR || '',
    CODE_WEB_TMUX: config.tmuxBin,
    CODE_WEB_SOCKET: config.tmuxSocket,
    [EDITOR_BUFFER_KEY]: `${BUFFER}-${session}`,
  }
}

export class TerminalLink implements ChatLink {
  lastActivity = Date.now()
  readonly busy = false
  private readonly options: TerminalOptions
  private readonly run: TmuxRun
  private state: ChatState = 'idle'
  private closed = false
  private error = ''
  private place = ''
  private poller: NodeJS.Timeout | undefined
  // Leave was pressed for Claude in tmux-web: /exit goes in once the turn ends.
  private exiting = false
  private exitSent = false
  private exitBy = 0
  private unreadable = 0

  constructor(options: TerminalOptions) {
    this.options = options
    this.run = options.run ?? tmuxRunner(options.config.tmuxBin)
  }

  // Claude in tmux-web stays linked for as long as it runs, so the page shows it as joined and can close it.
  get stays(): boolean {
    return Boolean(this.options.terminal)
  }

  status(): ChatStatus {
    const { terminal, attach } = this.options
    const where = terminal
      ? 'Claude runs in tmux-web. Answer approvals and questions in the terminal panel, or attach from a terminal.'
      : `Messages go to your terminal in tmux ${this.place || 'pane'}. Approvals and questions are answered there.`
    return {
      joined: !this.closed,
      mode: 'terminal',
      state: this.closed ? 'closed' : this.state,
      leaving: this.exiting && !this.closed,
      draft: '',
      asks: [],
      error: this.error,
      notice: '',
      where: this.closed ? '' : where,
      closesOnLeave: Boolean(terminal),
      ...(terminal && !this.closed ? { terminal, attach } : {}),
    }
  }

  async start(): Promise<void> {
    await this.refresh()
    if (this.closed) return
    await this.verifyPane()
    this.poller = setInterval(() => void this.refresh(), POLL_MS)
    this.publish()
  }

  async send(text: string): Promise<void> {
    await this.refresh()
    if (this.closed) throw new Error('The terminal session has closed.')
    if (this.exiting) throw new Error('This chat is closing.')
    if (this.state === 'waiting') throw new Error('Claude is waiting for an answer in the terminal. Answer it there, then send again.')
    await this.verifyPane()
    await this.type(text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, ''))
    this.lastActivity = Date.now()
    this.state = 'working'
    this.publish()
  }

  // A rename goes in only while Claude is idle, so it never lands in the middle of a turn.
  async rename(name: string): Promise<void> {
    await this.refresh()
    if (this.closed) throw new Error('The terminal session has closed.')
    if (this.exiting) throw new Error('This chat is closing.')
    if (this.state !== 'idle') throw new Error('Claude is busy. Rename the session once its turn ends.')
    await this.verifyPane()
    await this.type(`/rename ${name}`)
    this.lastActivity = Date.now()
  }

  // Leave on the page. Claude in tmux-web gets /exit once its turn ends, which also ends its tmux session. A pane in your
  // own tmux is only disconnected: you opened it there, so you close it there.
  async end(): Promise<void> {
    if (!this.options.terminal) return this.leave()
    await this.refresh()
    if (this.closed || this.exiting) return
    if (this.state === 'waiting') throw new Error('Claude is waiting for an answer in the terminal. Answer it there, then leave again.')
    this.exiting = true
    this.publish()
    if (this.state === 'idle') await this.exit()
  }

  // Esc in Claude's pane, then waits for the turn to end, so the transcript shows how it ended.
  async interrupt(): Promise<boolean> {
    await this.refresh()
    if (this.state !== 'working') return false
    await this.verifyPane()
    await this.tmux(['send-keys', '-t', this.options.pane, 'Escape'])
    for (const until = Date.now() + STOP_TIMEOUT_MS; this.state === 'working' && !this.closed && Date.now() < until; ) {
      await sleep(STOP_POLL_MS)
      await this.refresh()
    }
    return this.state !== 'working'
  }

  // Ctrl+C empties Claude's input box. On an empty box it only shows a hint, and a second press would be needed to exit.
  async clearInput(): Promise<void> {
    await this.verifyPane()
    await this.tmux(['send-keys', '-t', this.options.pane, 'C-c'])
  }

  respond(_id: string, _decision: Decision): boolean {
    return false
  }

  leave(): void {
    this.close('')
  }

  // Ctrl+C first cancels whatever is in Claude's input, so /exit runs as a command rather than ending a draft.
  private async exit(): Promise<void> {
    if (this.exitSent) return
    this.exitSent = true
    try {
      await this.verifyPane()
      await this.tmux(['send-keys', '-t', this.options.pane, 'C-c'])
      await sleep(ENTER_DELAY_MS)
      await this.type('/exit')
      this.exitBy = Date.now() + EXIT_TIMEOUT_MS
    } catch (error) {
      this.stopExiting(`Could not close Claude: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  }

  private stopExiting(error: string): void {
    this.exiting = false
    this.exitSent = false
    this.exitBy = 0
    this.error = error
    this.publish()
  }

  // Puts the text in Claude's input and presses Enter: through the page's editor when Claude has it, otherwise as a paste.
  private async type(text: string): Promise<void> {
    const { pane, editorBuffer } = this.options
    if (editorBuffer) await this.typeThroughEditor(text, editorBuffer)
    else {
      await this.tmux(['load-buffer', '-b', BUFFER, '-'], text)
      await this.tmux(['paste-buffer', '-b', BUFFER, '-d', '-p', '-t', pane])
    }
    await sleep(ENTER_DELAY_MS)
    await this.tmux(['send-keys', '-t', pane, 'Enter'])
  }

  // Claude Code wraps a pasted message of a few lines or more in <pasted_content> tags, but takes text from its external
  // editor as typed. Here that editor is the page's helper: Ctrl+G opens it, and it takes the message from a tmux buffer,
  // deletes the buffer and closes. Claude Code reads the prompt file back as soon as the helper exits.
  private async typeThroughEditor(text: string, buffer: string): Promise<void> {
    await this.tmux(['load-buffer', '-b', buffer, '-'], text)
    await this.tmux(['send-keys', '-t', this.options.pane, 'C-g'])
    const until = Date.now() + EDITOR_TIMEOUT_MS
    while (await this.hasBuffer(buffer)) {
      if (Date.now() > until) {
        await this.tmux(['delete-buffer', '-b', buffer]).catch(() => undefined)
        throw new Error('Claude Code did not open its editor for the message (Ctrl+G), so nothing was sent. Send again.')
      }
      await sleep(EDITOR_POLL_MS)
    }
  }

  private async hasBuffer(buffer: string): Promise<boolean> {
    const names = await this.tmux(['list-buffers', '-F', '#{buffer_name}']).catch(() => '')
    return names.split('\n').includes(buffer)
  }

  private async refresh(): Promise<void> {
    if (this.closed) return
    const { config, pid, id } = this.options
    const { entry, reason, unreadable } = await checkEntry(config.registryDir, pid, id)
    if (!entry && unreadable && this.unreadable < UNREADABLE_POLLS) {
      this.unreadable++
      logEvent('chat', id, `link kept for now: ${reason}`)
      return
    }
    if (!entry) {
      logEvent('chat', id, `link closed${this.exiting ? ' after Leave' : ''}: ${reason}`)
      return this.close(this.exiting ? '' : 'The terminal session closed. Join again to chat from here.')
    }
    this.unreadable = 0
    if (this.exitBy && Date.now() > this.exitBy) this.stopExiting('Claude Code did not close after /exit. Leave again, or close it in the terminal panel.')
    const state = STATES[entry.status] ?? 'idle'
    if (state === this.state) return
    this.state = state
    this.publish()
    if (state === 'idle' && this.exiting) void this.exit().catch(() => undefined)
  }

  private async verifyPane(): Promise<void> {
    const { pane, pid } = this.options
    const info = PANE_INFO.exec((await this.tmux(['display-message', '-p', '-t', pane, PANE_FORMAT])).trim())
    const [, panePid = '', panes = '', paneIndex = '', window = `pane ${pane}`] = info ?? []
    const place = Number(panes) > 1 ? `${window}, pane ${paneIndex}` : window
    // A tmux-web pane runs Claude itself, so the pane's process can be Claude rather than one of its parents.
    if (!Number(panePid) || ![pid, ...(await ancestors(pid))].includes(Number(panePid))) throw new Error(`tmux ${place} no longer holds this session.`)
    if (place === this.place) return
    this.place = place
    this.publish()
  }

  private close(error: string): void {
    if (this.closed) return
    this.closed = true
    clearInterval(this.poller)
    this.error = error
    this.publish()
    this.options.onClosed()
  }

  private publish(): void {
    this.options.publish(this.status())
  }

  private tmux(args: string[], input?: string): Promise<string> {
    return this.run(args, input)
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function ancestors(pid: number): Promise<number[]> {
  const lookup = await processLookup()
  const chain: number[] = []
  let current = pid
  while (current > 1 && chain.length < 32) {
    const parent = (await lookup(current))?.parent
    if (!parent) break
    chain.push(parent)
    current = parent
  }
  return chain
}
