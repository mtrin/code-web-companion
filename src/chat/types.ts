export type ChatState = 'starting' | 'idle' | 'working' | 'waiting' | 'closed'
export type ChatMode = 'headless' | 'terminal'

export interface Question {
  question: string
  header: string
  multiSelect: boolean
  options: { label: string; description: string }[]
}

export interface Ask {
  id: string
  tool: string
  title: string
  detail: string
  input: string
  defaultToNo: boolean
  questions?: Question[]
}

export interface ChatStatus {
  joined: boolean
  mode: ChatMode
  state: ChatState
  leaving: boolean
  draft: string
  asks: Ask[]
  error: string
  notice: string
  where?: string
  // tmux-web session name when Claude runs there; the page opens its terminal panel with it.
  terminal?: string
  // Command that attaches a terminal to that tmux-web session.
  attach?: string
  // Leaving ends Claude, which runs in tmux-web or headless; the page asks for confirmation first.
  closesOnLeave?: boolean
}

export interface Decision {
  behavior: 'allow' | 'deny'
  answers?: Record<string, string>
  message?: string
}

export interface ChatLink {
  readonly busy: boolean
  // Kept linked for as long as Claude runs: the idle sweep leaves it alone.
  readonly stays: boolean
  readonly lastActivity: number
  status(): ChatStatus
  start(): Promise<void>
  send(text: string): Promise<void>
  // True when it stopped a turn running in a terminal, so the caller can check whether Claude handed the prompt back.
  interrupt(): Promise<boolean | void>
  // Empties Claude Code's input box in its terminal.
  clearInput?(): Promise<void>
  respond(id: string, decision: Decision): boolean
  // Disconnects the page; the idle sweep and shutdown use it.
  leave(): void
  // Leave as pressed on the page, which may end Claude.
  end(): Promise<void>
  rename?(name: string): Promise<void>
}

export interface LinkOptions {
  id: string
  publish: (status: ChatStatus) => void
  onClosed: () => void
}
