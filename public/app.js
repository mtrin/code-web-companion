import { heightOf, textInView } from './align.js'
import { COLLAPSE_ICON, createAnnotator } from './annotate.js'
import { hint } from './keys.js'
import { createLayout } from './layout.js'
import { createPrompt } from './prompt.js'
import { createTerminal } from './terminal.js'

const OLD_PREFIX = 'code-md-viewer:'
for (const key of Object.keys(localStorage).filter((name) => name.startsWith(OLD_PREFIX))) {
  const renamed = `code-web-companion:${key.slice(OLD_PREFIX.length)}`
  if (localStorage.getItem(renamed) === null) localStorage.setItem(renamed, localStorage.getItem(key) ?? '')
  localStorage.removeItem(key)
}

const $ = (id) => document.getElementById(id)
const els = {
  expand: $('expand'),
  header: $('session-header'),
  notesChip: $('notes-chip'),
  sessions: $('sessions'),
  filter: $('filter'),
  title: $('title'),
  cwd: $('cwd'),
  openBadge: $('open-badge'),
  context: $('context'),
  status: $('status'),
  entries: $('entries'),
  draft: $('draft'),
  reading: $('reading'),
  sidebar: $('sidebar'),
  sidebarHandle: $('sidebar-handle'),
  sidebarToggle: $('sidebar-toggle'),
  sidebarFold: $('sidebar-fold'),
  sendOrbit: $('send-orbit'),
  dock: $('dock'),
  asks: $('asks'),
  chatError: $('chat-error'),
  chatNotice: $('chat-notice'),
  chatAttach: $('chat-attach'),
  compose: $('compose'),
  message: $('message'),
  chatState: $('chat-state'),
  leave: $('leave'),
  stop: $('stop'),
  send: $('send'),
  toast: $('toast'),
  toastText: $('toast-text'),
  toastAction: $('toast-action'),
  terminal: $('terminal'),
  terminalToggle: $('terminal-toggle'),
  older: $('older'),
  toBottom: $('to-bottom'),
  newSession: $('new-session'),
  newPanel: $('new-panel'),
  newFolder: $('new-folder'),
  newFolders: $('new-folders'),
}

const REFRESH_MS = 10_000
// A tab hidden this long logs when you come back to it, and checks its token.
const AWAY_MS = 10 * 60_000
const STICK_PX = 160
const ROLLABLE_ROWS = 24
const OLDER_MARGIN_PX = 600
const TO_BOTTOM_PX = 400
const TOAST_MS = 7000
const CHEVRON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ARCHIVE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2 3.5h12v3H2zM3 6.5v6.5h10V6.5M6.5 9h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'
const RESTORE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const TRASH_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.7 8.7h6.6l.7-8.7M6.7 7v4M9.3 7v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const WARN_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.2l6.2 11H1.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.3v3.2M8 11.4v.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
const HIGH_CONTEXT = 0.8
const ARM_GUARD_MS = 500
const ARM_MS = 4000
const CHAT_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 3h11v7.5h-6l-3 2.5v-2.5h-2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'
const COPY_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'
const JOIN_TITLES = {
  off: 'Join chat',
  starting: 'Starting Claude Code',
  idle: 'Chat ready',
  working: 'Claude is working',
  waiting: 'Claude is waiting for an answer',
  leaving: 'Claude is finishing this turn, then the chat closes',
}
const LEAVE_CONFIRM = 'Click again to leave. This closes Claude Code; joining again resumes the session'
const CHAT_STATES = {
  starting: 'Starting Claude Code',
  idle: 'Ready',
  working: 'Claude is working',
  waiting: 'Claude is waiting for an answer',
  closed: 'Reading only',
}
const TERMINAL_STATES = {
  starting: 'Starting Claude in tmux',
  idle: 'Ready, sending to your terminal',
  working: 'Claude is working in your terminal',
  waiting: 'Claude is waiting for an answer in your terminal',
  closed: 'Reading only',
}
const EXPAND_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5L9 7M2.5 13.5L7 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const LEAVE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M9.5 2.5h-6v11h6M7 8h7M11.5 5.5L14 8l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const SIDEBAR_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 3v10" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'
const DOWN_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v9.5M3.5 8.5L8 13l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const TO_BOTTOM_GAP = 12
const FOLD_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8.5 4L4.5 8l4 4M12.5 4l-4 4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
// Icons around Send sit on a quarter turn between two lines through its bottom-right corner: 270° runs left along its
// bottom edge, 0° up its right edge. The first icon sits on the first line, the last on the second, the rest evenly
// between, along a path that keeps ORBIT_GAP from Send.
const ORBIT_GAP = 6
const DRAFT_STORE = 'code-web-companion:draft:'
const FOLDER_STORE = 'code-web-companion:new-folder'
const NEW_ID = 'new'
const MAX_NAME_CHARS = 120
const PLUS_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'

let token = ''
let view = 'live'
let sessions = []
let current = null
let contextWindow = 0
let toastTimer
let expanded = false
let expanding = false
let pinned = false
let sending = false
let renaming = null
const sources = new WeakMap()
const annotator = createAnnotator({
  currentId: () => current?.id ?? null,
  replies,
  describe: describeReply,
  when,
  transcript: () => current?.meta?.transcript ?? '',
  send: sendMessage,
  compose: composeMessage,
  collapse,
  expanded: () => expanded,
  changed: paintChip,
  viewport,
  scroller: () => els.reading,
  openLink,
  tables: tableWidths,
  codes: codeHeights,
  breaks: messageBreaks,
  takePrompt: () => {
    const text = prompt.text()
    if (text) prompt.clear()
    return text
  },
  promptText: () => prompt.text(),
  setPrompt: (text) => {
    if (text !== prompt.text()) prompt.view.dispatch({ changes: { from: 0, to: prompt.view.state.doc.length, insert: text } })
  },
})
const prompt = createPrompt(els.message, { send: sendMessage, changed: saveDraft })
const terminal = createTerminal(els.terminal, { post: api, report })
els.sidebarToggle.innerHTML = SIDEBAR_ICON
els.sidebarFold.innerHTML = FOLD_ICON
const layout = createLayout({ sidebar: els.sidebar, handle: els.sidebarHandle, toggle: els.sidebarToggle, fold: els.sidebarFold })
let terminalOpen = false
let lastChatState = ''

// The message box takes focus back only when the terminal panel does not have it.
// In Edit the message is the notes view's page, so the cursor goes there and not to the hidden box.
function focusPrompt() {
  if (terminal.hasFocus() || (expanded && annotator.focus())) return
  prompt.focus()
}

function setTerminal(open) {
  terminalOpen = open && Boolean(current?.chat?.terminal)
  document.body.classList.toggle('with-terminal', terminalOpen)
  els.terminal.hidden = !terminalOpen
  els.terminalToggle.classList.toggle('active', terminalOpen)
  if (terminalOpen) {
    layout.terminalOpened()
    terminal.show(current.chat.terminal)
  } else {
    layout.terminalClosed()
    terminal.hide()
  }
}

// The companion makes a new token each time it starts, so a page from before a restart is refused once, takes the new
// token and tries again.
async function post(path, body, extra = {}) {
  const send = () =>
    fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-viewer-token': token },
      body: JSON.stringify(body ?? {}),
      ...extra,
    })
  const response = await send()
  if (response.status !== 403 || (await response.clone().json().catch(() => ({}))).refused !== 'token') return response
  await refreshToken(`${path} was refused`)
  return send()
}

async function refreshToken(why) {
  const fresh = (await (await fetch('/api/token')).json()).token
  if (!fresh || fresh === token) return
  token = fresh
  report('tab', `took the companion's new token: ${why}`)
}

// A failed request always says why, in a toast where the caller shows errors, and in the log.
async function api(path, body) {
  let response
  try {
    response = await post(path, body)
  } catch (error) {
    report('request', `${path} got no answer: ${error.message}`)
    return { ok: false, data: { error: 'The companion did not answer. Is it running?' } }
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    data.error ??= `${path} failed with status ${response.status}`
    report('request', `${path} failed with status ${response.status}: ${data.error}`)
  }
  return { ok: response.ok, data }
}

async function loadSessions() {
  try {
    const response = await fetch(view === 'live' ? '/api/sessions' : '/api/archived')
    sessions = (await response.json()).sessions
    contextWindow = sessions.find((s) => s.window)?.window ?? contextWindow
    if (current?.context) {
      const session = sessions.find((s) => s.id === current.id)
      if (session) {
        session.context = current.context
        session.estimated = current.estimated
      }
    }
    renderSessions()
    if (current) updateHeader(sessions.find((s) => s.id === current.id) ?? current.meta)
  } catch {
    els.status.textContent = 'session list unavailable'
  }
}

function renderSessions() {
  els.newSession.classList.toggle('active', Boolean(current?.fresh))
  if (renaming?.element.closest('#sessions')) return
  // A query that starts like a path, with ~ or /, filters by folder and anything else by title, so a word in every
  // folder, such as "work" in ~/workspace, still narrows the titles.
  const query = els.filter.value.trim().toLowerCase()
  const byFolder = /^[~/]/.test(query)
  const visible = sessions.filter((s) => !query || (byFolder ? s.cwd : s.title).toLowerCase().includes(query))
  els.sessions.replaceChildren(...visible.map(sessionRow))
}

function sessionRow(s) {
  const row = document.createElement('div')
  row.className = `row${s.id === current?.id ? ' active' : ''}`
  row.dataset.id = s.id
  row.dataset.chat = joinState(s.chat)
  const link = document.createElement('a')
  link.href = `#${s.id}`
  const updated = s.archivedAt ? `archived ${ago(s.archivedAt)}` : ago(s.updated)
  // On the folded strip a row is only this icon, coloured like the chat icon, with the title on hover.
  const strip = span('strip', '')
  strip.innerHTML = CHAT_ICON
  strip.title = s.title
  link.append(strip, span('t', s.title), span('m', `${s.cwd}  ·  ${updated}`))
  if (s.open) {
    const badges = span('badges', '')
    badges.append(badge(s.open, `open ${s.open}`, `Open in a terminal (${s.open})`))
    link.append(badges)
  }
  const actions = span('row-actions', '')
  const remove = rowButton(s.id, 'delete', TRASH_ICON)
  paintDelete(remove, s)
  actions.append(remove)
  if (view === 'live') {
    const archive = rowButton(s.id, 'archive', ARCHIVE_ICON)
    paintArchive(archive, s)
    const join = rowButton(s.id, 'join', CHAT_ICON)
    paintJoin(join, s.chat)
    actions.append(archive, join)
  } else {
    const restore = rowButton(s.id, 'restore', RESTORE_ICON)
    restore.title = 'Unarchive'
    actions.append(restore)
  }
  const bar = span('ctx', '')
  bar.append(span('fill', ''))
  row.append(link, actions, bar)
  paintRowContext(row, s.context, s.estimated)
  row.addEventListener('mouseleave', () => actions.querySelectorAll('button.armed').forEach(disarm))
  return row
}

function short(n) {
  if (n >= 999_500) return `${+(n / 1e6).toFixed(1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

function ratioOf(tokens) {
  return tokens && contextWindow ? tokens / contextWindow : 0
}

function contextLabel(tokens, estimated) {
  return `${estimated ? '~' : ''}${short(tokens)} / ${short(contextWindow)}, ${Math.round(ratioOf(tokens) * 100)}%`
}

function paintMeter(meter, tokens, estimated) {
  const ratio = ratioOf(tokens)
  meter.classList.toggle('high', ratio >= HIGH_CONTEXT)
  meter.classList.toggle('estimated', Boolean(estimated))
  meter.querySelector('.fill').style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`
}

function paintRowContext(row, tokens, estimated) {
  const bar = row.querySelector(':scope > .ctx')
  bar.hidden = !ratioOf(tokens)
  paintMeter(bar, tokens, estimated)
  row.querySelector(':scope > a').title = tokens ? `Context ${contextLabel(tokens, estimated)}${estimated ? ', estimated after compaction' : ''}` : ''
}

function showContext(tokens, estimated) {
  if (!current) return
  current.context = tokens
  current.estimated = estimated
  els.context.hidden = !ratioOf(tokens)
  if (tokens) {
    paintMeter(els.context, tokens, estimated)
    els.context.querySelector('.label').textContent = contextLabel(tokens, estimated)
    els.context.title = estimated
      ? `Context window: about ${tokens.toLocaleString()} of ${contextWindow.toLocaleString()} tokens, estimated after compaction until Claude's next reply`
      : `Context window: ${tokens.toLocaleString()} of ${contextWindow.toLocaleString()} tokens, as of the last reply`
  }
  const session = sessions.find((s) => s.id === current.id)
  if (session) {
    session.context = tokens
    session.estimated = estimated
  }
  const row = els.sessions.querySelector(`.row[data-id="${CSS.escape(current.id)}"]`)
  if (row) paintRowContext(row, tokens, estimated)
}

function paintDelete(button, session) {
  button.disabled = Boolean(session.open || session.chat)
  button.title = button.disabled ? 'Close or leave this session before deleting it' : 'Delete permanently, without archiving'
}

// Two-step buttons, such as permanent delete and a leave that closes Claude: the first click arms the button, which
// turns red and shows a warning, and a second click within a few seconds confirms. What the button showed comes back
// when it disarms.
const armedFrom = new WeakMap()

function arm(button, title, html = WARN_ICON) {
  armedFrom.set(button, { html: button.innerHTML, title: button.title })
  button.classList.add('armed')
  button.dataset.armedAt = String(Date.now())
  button.innerHTML = html
  button.title = title
  clearTimeout(Number(button.dataset.timer))
  button.dataset.timer = String(setTimeout(() => disarm(button), ARM_MS))
}

function disarm(button) {
  if (!button.classList.contains('armed')) return
  clearTimeout(Number(button.dataset.timer))
  button.classList.remove('armed')
  delete button.dataset.armedAt
  const before = armedFrom.get(button)
  if (before) {
    button.innerHTML = before.html
    button.title = before.title
  }
}

// True when this click confirms an armed button; otherwise the click arms it, or is ignored within `guard` ms of arming.
function confirmClick(button, title, html, guard = ARM_GUARD_MS) {
  if (!button.classList.contains('armed')) {
    arm(button, title, html)
    return false
  }
  if (Date.now() - Number(button.dataset.armedAt) < guard) return false
  disarm(button)
  return true
}

async function deleteAction(button) {
  if (!button.classList.contains('armed')) return arm(button, 'Click again to delete permanently. This cannot be undone')
  if (Date.now() - Number(button.dataset.armedAt) < ARM_GUARD_MS) return
  const id = button.dataset.id
  const session = sessions.find((s) => s.id === id)
  clearTimeout(Number(button.dataset.timer))
  button.classList.replace('armed', 'deleting')
  button.disabled = true
  const { ok, data } = await api(`/api/sessions/${id}/delete`)
  if (!ok) {
    button.classList.remove('deleting')
    button.disabled = false
    button.innerHTML = TRASH_ICON
    return toast(data.error ?? 'Could not delete this session')
  }
  toast(`Deleted ${session?.title ?? id}`)
  await loadSessions()
  if (current?.id !== id) return
  current.source.close()
  current = null
  els.entries.replaceChildren()
  location.hash = sessions[0]?.id ?? ''
  open(selectedId())
}

function rowButton(id, action, icon) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'row-action'
  button.dataset.id = id
  button.dataset.action = action
  button.innerHTML = icon
  return button
}

function joinState(chat) {
  if (!chat || !(chat.joined || chat.state === 'starting')) return 'off'
  if (chat.leaving) return 'leaving'
  return CHAT_STATES[chat.state] && chat.state !== 'closed' ? chat.state : 'idle'
}

function paintJoin(button, chat) {
  const state = joinState(chat)
  if (state === 'off' || state === 'leaving') disarm(button)
  const armed = button.classList.contains('armed')
  button.className = `row-action join ${state}${armed ? ' armed' : ''}`
  button.setAttribute('aria-pressed', String(state !== 'off'))
  if (!armed) button.title = joinTitle(state, chat)
}

function joinTitle(state, chat) {
  if (state === 'off' || state === 'leaving') return JOIN_TITLES[state]
  if (chat.closesOnLeave) return `${JOIN_TITLES[state]}. Click to leave, which closes Claude Code`
  const where = chat.mode === 'terminal' ? '. Messages go to your tmux terminal' : ''
  return `${JOIN_TITLES[state]}. Click to go back to reading${where}`
}

function paintArchive(button, session) {
  button.disabled = Boolean(session.open || session.chat)
  button.title = button.disabled ? 'Close or leave this session before archiving it' : 'Archive'
}

function setRowChat(id, status) {
  const chat =
    joinState(status) === 'off' ? null : { joined: status.joined, mode: status.mode, state: status.state, leaving: status.leaving, closesOnLeave: status.closesOnLeave }
  const session = sessions.find((s) => s.id === id)
  if (session) session.chat = chat
  const selector = (action) => `button.row-action[data-action="${action}"][data-id="${CSS.escape(id)}"]`
  const row = els.sessions.querySelector(`.row[data-id="${CSS.escape(id)}"]`)
  if (row) row.dataset.chat = joinState(chat)
  const join = els.sessions.querySelector(selector('join'))
  if (join) paintJoin(join, chat)
  const archive = els.sessions.querySelector(selector('archive'))
  if (archive && session) paintArchive(archive, session)
  const remove = els.sessions.querySelector(selector('delete'))
  if (remove && session && !remove.classList.contains('armed')) paintDelete(remove, session)
}

function badge(text, className, title) {
  const el = span(`badge ${className}`, text)
  el.title = title
  return el
}

function span(className, text) {
  const el = document.createElement('span')
  el.className = className
  el.textContent = text
  return el
}

// A record's date and time as the browser's locale writes them, without seconds; the year only when it is not this one.
function when(iso) {
  const date = new Date(iso)
  const year = date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }
  return {
    day: date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...year }),
    time: date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  }
}

function stamp(iso) {
  if (!iso) return ''
  const { day, time } = when(iso)
  return `${day} ${time}`
}

function ago(iso) {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

function selectedId() {
  return location.hash.slice(1) || sessions[0]?.id
}

function leaveCurrent() {
  const switching = Boolean(current)
  current?.source.close()
  collapse()
  setTerminal(false)
  if (switching) layout.sessionSwitched()
  lastChatState = ''
  els.entries.replaceChildren()
  els.context.hidden = true
}

function open(id) {
  if (!id || current?.id === id) return
  if (id === NEW_ID) return openNew()
  leaveCurrent()
  els.newPanel.hidden = true
  els.expand.hidden = false
  els.title.textContent = 'Loading'
  const source = new EventSource(`/api/sessions/${encodeURIComponent(id)}/events`)
  current = { id, source, lastSeq: -1, firstSeq: Infinity, older: false, meta: null, chat: null, lost: false }
  paintOlder()
  prompt.reset(localStorage.getItem(DRAFT_STORE + id) ?? '')
  showChat({ joined: false, state: 'closed', leaving: false, draft: '', asks: [], error: '' })
  paintChip()
  renderSessions()
  const session = current
  source.addEventListener('snapshot', (event) => {
    const data = JSON.parse(event.data)
    current.meta = data.meta
    contextWindow = data.meta.window ?? contextWindow
    updateHeader(data.meta)
    replace(data.entries, data.older)
    showContext(data.context, data.estimated)
  })
  source.addEventListener('context', (event) => {
    const data = JSON.parse(event.data)
    showContext(data.tokens, data.estimated)
  })
  source.addEventListener('append', (event) => append(JSON.parse(event.data).entries, false))
  source.addEventListener('reset', (event) => {
    const data = JSON.parse(event.data)
    replace(data.entries, data.older)
  })
  source.addEventListener('remove', (event) => remove(JSON.parse(event.data).ids))
  source.addEventListener('chat', (event) => showChat(JSON.parse(event.data)))
  source.onopen = () => {
    els.status.textContent = 'live'
    if (session.lost) {
      report('session', 'live again after a lost connection', session.id)
      // A lost connection is often a restart, and a restart means a new token.
      void refreshToken('the live connection came back').catch(() => undefined)
    }
    session.lost = false
  }
  source.onerror = () => {
    els.status.textContent = 'reconnecting'
    if (!session.lost) report('session', 'connection lost, reconnecting', session.id)
    session.lost = true
  }
}

// A new session: a folder to start Claude Code in and the message box. Claude starts with the first message, since
// Claude Code keeps no transcript for a session until something happens in it.
function openNew() {
  leaveCurrent()
  current = { id: NEW_ID, fresh: true, source: { close() {} }, lastSeq: -1, firstSeq: Infinity, older: false, meta: null, chat: null, lost: false }
  paintOlder()
  els.title.textContent = 'New session'
  els.title.title = ''
  document.title = 'New session'
  els.cwd.textContent = ''
  els.openBadge.hidden = true
  els.status.textContent = ''
  els.newPanel.hidden = false
  els.expand.hidden = true
  prompt.reset(localStorage.getItem(DRAFT_STORE + NEW_ID) ?? '')
  paintNew('idle', '')
  paintChip()
  renderSessions()
  void loadFolders()
  focusPrompt()
}

function paintNew(state, error) {
  const starting = state === 'starting'
  paintDock()
  els.compose.classList.remove('off', 'finishing')
  els.compose.title = ''
  prompt.setEnabled(!starting)
  els.send.hidden = false
  els.send.disabled = starting
  els.leave.hidden = true
  els.stop.hidden = true
  els.chatState.textContent = starting ? 'Starting Claude in tmux' : 'Claude starts when you send'
  els.chatState.className = starting ? 'starting' : 'idle'
  els.chatState.title = ''
  els.chatNotice.hidden = true
  els.chatError.hidden = !error
  els.chatError.textContent = error
  els.chatAttach.hidden = true
  els.draft.hidden = true
  els.terminalToggle.hidden = true
  els.newFolder.disabled = starting
  renderAsks([])
  placeOrbit()
}

async function loadFolders() {
  const folders = await fetch('/api/folders')
    .then((response) => response.json())
    .then((data) => data.folders ?? [])
    .catch(() => [])
  els.newFolders.replaceChildren(...folders.map((folder) => Object.assign(document.createElement('option'), { value: folder })))
  if (!els.newFolder.value) els.newFolder.value = localStorage.getItem(FOLDER_STORE) || folders[0] || ''
}

async function startNew() {
  const text = prompt.text().trim()
  if (!text || sending) return
  const cwd = els.newFolder.value.trim()
  if (!cwd) {
    toast('Pick a folder for the new session')
    return els.newFolder.focus()
  }
  const session = current
  sending = true
  paintNew('starting', '')
  const { ok, data } = await api('/api/sessions/new', { cwd, text })
  sending = false
  if (ok) {
    localStorage.removeItem(DRAFT_STORE + NEW_ID)
    localStorage.setItem(FOLDER_STORE, cwd)
    await loadSessions()
  }
  if (current !== session) return
  if (!ok) return paintNew('idle', data.error ?? 'Could not start the session')
  prompt.clear()
  location.hash = data.id
}

function updateHeader(meta) {
  if (!meta) return
  current.meta = meta
  if (renaming?.element !== els.title) els.title.textContent = meta.title
  els.title.title = `${meta.title}\nDouble-click to rename`
  els.cwd.textContent = meta.cwd
  els.cwd.title = meta.cwd
  document.title = meta.title
  els.openBadge.hidden = !meta.open
  els.openBadge.className = `badge open ${meta.open ?? ''}`
  els.openBadge.textContent = meta.open ? `open in terminal, ${meta.open}` : ''
  paintDock()
  paintBusy()
}

// Claude's latest progress note shows while it works, until something follows it. Notes never stay under a reply.
function paintBusy() {
  const state = current?.chat?.joined ? current.chat.state : current?.meta?.open
  const busy = Boolean(state) && ['working', 'busy', 'waiting'].includes(state)
  if (els.entries.classList.contains('busy') === busy) return
  const stick = nearBottom()
  els.entries.classList.toggle('busy', busy)
  if (stick) els.reading.scrollTop = els.reading.scrollHeight
}

function paintDock() {
  els.dock.hidden = !current || Boolean(current.meta?.archivedAt)
}

function replace(entries, older) {
  els.entries.replaceChildren()
  current.lastSeq = -1
  current.firstSeq = entries[0]?.seq ?? Infinity
  current.older = Boolean(older)
  append(entries, true)
  paintOlder()
  requestAnimationFrame(nearTop)
}

function paintOlder() {
  els.older.hidden = !current?.older
}

function nearTop() {
  if (!current?.older || els.older.hidden) return
  if (els.older.getBoundingClientRect().bottom > els.reading.getBoundingClientRect().top - OLDER_MARGIN_PX) void loadOlder()
}

async function loadOlder() {
  if (!current?.older || current.loadingOlder) return false
  const session = current
  session.loadingOlder = true
  els.older.classList.add('loading')
  const path = `/api/sessions/${encodeURIComponent(session.id)}/entries?before=${session.firstSeq}`
  const data = await fetch(path)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .catch((error) => {
      report('session', `earlier entries did not load: ${error.message}`, session.id)
      return null
    })
  session.loadingOlder = false
  els.older.classList.remove('loading')
  if (current !== session || !data) return false
  session.older = data.older
  prepend(data.entries)
  paintOlder()
  requestAnimationFrame(nearTop)
  return true
}

function prepend(entries) {
  const fresh = entries.filter((entry) => entry.seq < current.firstSeq)
  if (!fresh.length) return
  const anchor = els.entries.querySelector(':scope > article:not(.thinking)')
  const before = anchor?.getBoundingClientRect().top
  const articles = fresh.map(entryElement)
  current.firstSeq = fresh[0].seq
  els.entries.prepend(...articles)
  markRollable(articles)
  if (anchor) els.reading.scrollTop += anchor.getBoundingClientRect().top - before
  repliesChanged()
}

function report(area, message, id = current?.id ?? '') {
  if (!token) return
  void post('/api/log', { area, id, message }, { keepalive: true }).catch(() => undefined)
}

async function ensureMarkdown(articles) {
  const missing = articles.filter((article) => !sources.has(article))
  if (!missing.length || !current) return true
  const session = current
  const ids = missing.map((article) => article.dataset.id)
  const path = `/api/sessions/${encodeURIComponent(session.id)}/markdown?ids=${ids.map(encodeURIComponent).join(',')}`
  const data = await fetch(path)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .catch((error) => {
      report('session', `Markdown did not load: ${error.message}`, session.id)
      return null
    })
  if (!data) return false
  for (const article of missing) {
    const text = data.markdown[article.dataset.id]
    if (typeof text === 'string') sources.set(article, text)
  }
  return missing.every((article) => sources.has(article))
}

function replyArticles(replyId) {
  return replies(current?.id).find((reply) => reply.id === replyId)?.parts ?? []
}

async function ensureReply(replyId) {
  return replyId ? ensureMarkdown(replyArticles(replyId)) : true
}

function nearBottom() {
  return els.reading.scrollHeight - els.reading.scrollTop - els.reading.clientHeight < STICK_PX
}

function append(entries, jump) {
  const stick = jump || nearBottom()
  const fragment = document.createDocumentFragment()
  const added = []
  for (const entry of entries) {
    if (entry.seq <= current.lastSeq) continue
    current.lastSeq = entry.seq
    if (!Number.isFinite(current.firstSeq)) current.firstSeq = entry.seq
    const article = entryElement(entry)
    added.push(article)
    fragment.append(article)
  }
  els.entries.append(fragment)
  markRollable(added)
  if (stick) els.reading.scrollTop = els.reading.scrollHeight
  repliesChanged()
}

function remove(ids) {
  for (const id of ids) els.entries.querySelector(`article[data-id="${CSS.escape(id)}"]`)?.remove()
  repliesChanged()
}

function repliesChanged() {
  if (expanded) {
    const shownId = annotator.shownKey().split(' ')[0]
    const needed = [...replyArticles(shownId), ...(replies(current?.id).at(-1)?.parts ?? [])]
    if (needed.some((article) => !sources.has(article))) {
      const session = current
      void ensureMarkdown(needed).then(() => current === session && expanded && syncReplies())
      return paintNoted()
    }
  }
  syncReplies()
}

function syncReplies() {
  annotator.sync()
  place()
  paintNoted()
}

// A reply with notes keeps its notes icon lit.
function paintNoted() {
  if (!current) return
  const noted = annotator.noted()
  for (const button of els.entries.querySelectorAll('button.notes-entry.noted')) button.classList.remove('noted')
  for (const reply of replies(current.id)) {
    if (!noted.has(reply.id)) continue
    for (const id of reply.key.split(' ')) els.entries.querySelector(`article[data-id="${CSS.escape(id)}"] button.notes-entry`)?.classList.add('noted')
  }
}

// Claude's replies in the open session, oldest first. A reply is the reply entries between two of your prompts, named
// by its first entry, which stays the same while the reply grows.
function replies(id) {
  if (!current || current.id !== id) return []
  const groups = []
  let group = null
  for (const article of els.entries.querySelectorAll(':scope > article')) {
    if (article.classList.contains('prompt')) group = null
    if (!article.classList.contains('reply')) continue
    if (!group) groups.push((group = { id: article.dataset.id, ts: article.dataset.ts ?? '', parts: [] }))
    group.parts.push(article)
  }
  return groups.map(({ id, ts, parts }) => ({
    id,
    ts,
    parts,
    key: parts.map((article) => article.dataset.id).join(' '),
    get text() {
      return parts.map((article) => sources.get(article) ?? '').join('\n\n')
    },
    // Where each entry starts in that text, in the same order as the IDs in the key.
    get starts() {
      let at = 0
      return parts.map((article) => {
        const start = at
        at += (sources.get(article) ?? '').length + 2
        return start
      })
    },
  }))
}

// The reply an entry belongs to: the first reply entry since the prompt before it.
function replyOf(article) {
  let first = article
  for (let at = article.previousElementSibling; at && !at.classList.contains('prompt'); at = at.previousElementSibling) {
    if (at.matches('article.reply')) first = at
  }
  return first.dataset.id
}

const PROMPT_WORDS = 5
const PROMPT_WORDS_MAX = 12

// How a message names one of Claude's replies: its time, and the prompt it answered by its first words, as many as it
// takes to tell that prompt from your others. When you wrote the same words more than once, nth and of say which time
// it was. A reply to a finished task names the task by its summary instead.
function describeReply(id, replyId) {
  if (!current || current.id !== id) return null
  const articles = [...els.entries.querySelectorAll(':scope > article')]
  const index = articles.findIndex((article) => article.dataset.id === replyId)
  if (index < 0) return null
  const prompts = articles.filter((article) => article.classList.contains('prompt') && !article.classList.contains('task'))
  const asked = articles.slice(0, index).findLast((article) => article.classList.contains('prompt'))
  const time = when(articles[index].dataset.ts || new Date().toISOString())
  if (asked?.classList.contains('task')) return { ...time, to: '', after: taskSummary(asked) }
  return { ...time, to: '', ...(asked ? promptName(asked, prompts) : {}) }
}

function taskSummary(article) {
  const line = article.querySelector(':scope > .body > p')?.textContent.split('\n')[0] ?? ''
  return line.split(' · ')[0].trim()
}

function promptName(asked, prompts) {
  const wordsOf = (article) => (sources.get(article) ?? '').trim().split(/\s+/).filter(Boolean)
  const words = wordsOf(asked)
  const others = prompts.map((article) => [article, wordsOf(article)])
  let size = Math.min(PROMPT_WORDS, words.length)
  const clash = (n) =>
    others.filter(([article, other]) => article !== asked && (n < words.length ? other.slice(0, n).join(' ') === words.slice(0, n).join(' ') : other.join(' ') === words.join(' ')))
  while (clash(size).length && size < Math.min(PROMPT_WORDS_MAX, words.length)) size++
  const to = `"${words.slice(0, size).join(' ')}${size < words.length ? '…' : ''}"`
  const same = clash(size)
  if (!same.length) return { to }
  const all = [asked, ...same.map(([article]) => article)]
  const nth = all.filter((article) => article.compareDocumentPosition(asked) & Node.DOCUMENT_POSITION_FOLLOWING).length + 1
  return { to, nth, of: all.length }
}

function entryElement(entry) {
  const article = document.createElement('article')
  article.className = `entry ${entry.kind}`
  article.dataset.id = entry.id
  article.dataset.lines = entry.lines
  article.dataset.rows = entry.rows ?? entry.lines
  article.dataset.ts = entry.ts ?? ''
  if (entry.kind === 'event') return eventElement(article, entry)
  const header = document.createElement('header')
  const copy = document.createElement('button')
  copy.type = 'button'
  copy.className = 'copy-entry'
  copy.title = 'Copy as Markdown'
  copy.innerHTML = COPY_ICON
  if (entry.kind === 'prompt' && entry.label.startsWith('You')) article.classList.add('own')
  if (entry.kind === 'prompt' && /^(?:Task|Session)/.test(entry.label)) article.classList.add('task')
  if (entry.label === 'Claude, thinking') article.classList.add('thinking')
  header.append(span('who', entry.label), span('when', stamp(entry.ts)))
  const body = document.createElement('div')
  body.className = 'body'
  body.innerHTML = entry.html
  if (article.classList.contains('own')) foldForClaude(body, entry.markdown)
  const footer = document.createElement('footer')
  footer.append(copy)
  if (entry.kind === 'reply') {
    const notes = document.createElement('button')
    notes.type = 'button'
    notes.className = 'notes-entry'
    notes.title = 'Take notes on this reply, where it stands'
    notes.innerHTML = EXPAND_ICON
    footer.append(notes)
  }
  article.append(header, body, footer)
  if (typeof entry.markdown === 'string') sources.set(article, entry.markdown)
  return article
}

// A notes message ends its notes with a comment only Claude needs: record IDs, the transcript, and which copy of a
// repeated quote or prompt you mean. Your prompt shows that comment as a faint label that opens it on a click. Only the
// page's own comment folds this way; one you write yourself shows as typed, and the copy button copies everything.
// Notes start with a quote or a reply header; messages from before 0.5.1 start with a "Notes on" line.
const FOR_CLAUDE = /^(?:> |Your |Notes on )[\s\S]*?\n\n(<!-- For Claude:\n[\s\S]*?\n-->)(?:\n\n---\n\n|$)/

function foldForClaude(body, source) {
  const comment = FOR_CLAUDE.exec(source ?? '')?.[1]
  const shown = comment && [...body.querySelectorAll(':scope > p')].find((p) => p.textContent.startsWith('<!-- For Claude:'))
  if (!shown) return
  const label = document.createElement('button')
  label.type = 'button'
  label.className = 'for-claude'
  label.textContent = 'for Claude'
  label.title = 'What these notes tell Claude besides the quotes'
  label.setAttribute('aria-expanded', 'false')
  const text = document.createElement('pre')
  text.className = 'for-claude-text'
  text.hidden = true
  text.textContent = comment
  shown.replaceWith(label, text)
}

function eventElement(article, entry) {
  const body = document.createElement('div')
  body.className = 'body'
  body.innerHTML = entry.html
  if (entry.ts) body.append(span('when', stamp(entry.ts)))
  article.append(body)
  if (typeof entry.markdown === 'string') sources.set(article, entry.markdown)
  return article
}

function markRollable(articles) {
  const big = articles.filter((article) => article.querySelector(':scope > header') && Number(article.dataset.rows) > ROLLABLE_ROWS)
  for (const article of big) {
    // Claude's replies and your own prompts start open; tool output, events and other prompts start rolled up.
    const rolled = !article.classList.contains('reply') && !article.classList.contains('own')
    article.classList.add('rollable')
    article.classList.toggle('rolled', rolled)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'roll'
    button.title = 'Roll or unroll'
    button.setAttribute('aria-expanded', String(!rolled))
    button.innerHTML = CHEVRON
    const header = article.querySelector(':scope > header')
    header.prepend(button)
    header.append(span('size', `${article.dataset.lines} lines`))
  }
}

function toggleRoll(article) {
  const rolled = article.classList.toggle('rolled')
  article.querySelector(':scope > header .roll').setAttribute('aria-expanded', String(!rolled))
  if (rolled) article.scrollIntoView({ block: 'nearest' })
}

function showChat(status) {
  const stick = nearBottom()
  const chatting = isChatting(status)
  const finishing = status.joined && status.leaving
  if (current) {
    current.chat = status
    setRowChat(current.id, status)
  }
  const labels = status.mode === 'terminal' ? TERMINAL_STATES : CHAT_STATES
  paintDock()
  els.compose.classList.toggle('off', !chatting)
  els.compose.classList.toggle('finishing', Boolean(finishing))
  els.compose.title = chatting || finishing ? '' : 'Click to join this chat'
  prompt.setEnabled(chatting)
  els.send.hidden = !chatting
  els.leave.hidden = !chatting
  if (!chatting) disarm(els.leave)
  if (!els.leave.classList.contains('armed')) els.leave.title = status.closesOnLeave ? 'Leave this chat. This closes Claude Code' : 'Leave this chat and go back to reading'
  placeOrbit()
  const closing = status.state === 'working' ? 'Claude is finishing this turn, then the chat closes' : 'Closing Claude Code'
  els.chatState.textContent = finishing ? closing : labels[status.state] ?? status.state
  els.chatState.className = status.state
  els.chatState.title = status.where ?? ''
  els.stop.hidden = status.state !== 'working'
  els.send.disabled = !chatting || sending || status.state === 'waiting'
  els.chatNotice.hidden = !status.notice
  els.chatNotice.textContent = status.notice ?? ''
  els.chatError.hidden = !status.error
  els.chatError.textContent = status.error
  els.chatAttach.hidden = !status.attach
  els.chatAttach.title = status.attach ? `Copy the command that attaches a terminal to this session: ${status.attach}` : ''
  els.draft.hidden = !status.draft
  els.draft.textContent = status.draft
  renderAsks(status.asks)
  paintTerminal(status)
  paintBusy()
  if (stick) els.reading.scrollTop = els.reading.scrollHeight
  if (chatting && current?.focusOnJoin) {
    current.focusOnJoin = false
    focusPrompt()
  }
}

// Each icon's bottom-right corner goes on the path from (-left, 0), beside Send and level with its bottom, up Send's
// left side and along its top to (0, -up), above Send and flush with its right edge.
function placeOrbit() {
  if (els.send.hidden || !els.send.offsetWidth) return
  const icons = [els.leave, els.expand].filter((icon) => !icon.hidden)
  const left = els.send.offsetWidth + ORBIT_GAP
  const up = els.send.offsetHeight + ORBIT_GAP
  icons.forEach((icon, index) => {
    const along = (icons.length === 1 ? 1 : index / (icons.length - 1)) * (up + left)
    icon.style.setProperty('--x', `${along <= up ? -left : along - up - left}px`)
    icon.style.setProperty('--y', `${along <= up ? -along : -up}px`)
  })
}

// The Terminal button shows for chats in tmux-web. The panel opens by itself when Claude starts waiting for an answer.
function paintTerminal(status) {
  els.terminalToggle.hidden = !status.terminal || status.state === 'starting'
  if (terminalOpen && terminal.name !== status.terminal) setTerminal(Boolean(status.terminal))
  if (status.terminal && status.state === 'waiting' && lastChatState !== 'waiting') {
    setTerminal(true)
    terminal.focus()
  }
  lastChatState = status.state
}

function renderAsks(asks) {
  const ids = asks.map((ask) => ask.id).join(' ')
  if (els.asks.dataset.ids === ids) return
  els.asks.dataset.ids = ids
  els.asks.replaceChildren(...asks.map(askCard))
}

function askCard(ask) {
  const card = document.createElement('div')
  card.className = 'ask'
  card.dataset.id = ask.id
  card.append(span('ask-title', ask.title))
  if (ask.detail) card.append(span('ask-detail', ask.detail))
  if (ask.questions?.length) {
    ask.questions.forEach((question, index) => card.append(questionBlock(question, index)))
  } else if (ask.input) {
    const pre = document.createElement('pre')
    pre.className = 'ask-input'
    pre.textContent = ask.input
    card.append(pre)
  }
  const actions = document.createElement('div')
  actions.className = 'ask-actions'
  const deny = document.createElement('button')
  deny.type = 'button'
  deny.dataset.decision = 'deny'
  deny.textContent = ask.questions?.length ? 'Skip' : 'Deny'
  const allow = document.createElement('button')
  allow.type = 'button'
  allow.className = 'primary'
  allow.dataset.decision = 'allow'
  allow.textContent = ask.questions?.length ? 'Send answers' : 'Allow'
  actions.append(deny, allow)
  card.append(actions)
  return card
}

function questionBlock(question, index) {
  const block = document.createElement('fieldset')
  block.className = 'question'
  block.dataset.question = question.question
  const legend = document.createElement('legend')
  legend.append(span('chip', question.header), span('q', question.question))
  block.append(legend)
  const type = question.multiSelect ? 'checkbox' : 'radio'
  for (const option of question.options) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = type
    input.name = `q${index}`
    input.value = option.label
    label.append(input, span('label', option.label))
    if (option.description) label.append(span('desc', option.description))
    block.append(label)
  }
  const other = document.createElement('input')
  other.type = 'text'
  other.className = 'other'
  other.placeholder = 'Other answer'
  block.append(other)
  return block
}

function collectAnswers(card) {
  const answers = {}
  for (const block of card.querySelectorAll('fieldset.question')) {
    const picked = [...block.querySelectorAll('input:checked')].map((input) => input.value)
    const other = block.querySelector('input.other').value.trim()
    if (other) picked.push(other)
    if (picked.length) answers[block.dataset.question] = picked.join(', ')
  }
  return answers
}

async function decide(button) {
  const card = button.closest('.ask')
  const behavior = button.dataset.decision
  const body = { behavior }
  if (behavior === 'allow' && card.querySelector('fieldset.question')) body.answers = collectAnswers(card)
  for (const control of card.querySelectorAll('button')) control.disabled = true
  const { ok, data } = await api(`/api/sessions/${current.id}/chat/asks/${encodeURIComponent(card.dataset.id)}`, body)
  if (!ok) {
    for (const control of card.querySelectorAll('button')) control.disabled = false
    toast(data.error ?? 'Could not send the decision')
  }
}

function isChatting(status) {
  return Boolean(status && (status.joined || status.state === 'starting') && !status.leaving)
}

async function toggleJoin(button) {
  const id = button.dataset.id
  const status = current?.id === id ? current.chat : sessions.find((s) => s.id === id)?.chat
  const state = joinState(status)
  if (state === 'leaving') return
  const active = state !== 'off'
  if (active) return leave(id, status, button)
  location.hash = id
  open(id)
  current.focusOnJoin = true
  button.disabled = true
  const { ok, data } = await api(`/api/sessions/${id}/chat/join`)
  button.disabled = false
  if (!ok) return toast(data.error ?? 'Could not join this session')
  if (current?.id === id) showChat(data)
  else setRowChat(id, data)
}

// Leave from the chat icon on a sidebar row or the Leave icon by Send. When leaving closes Claude, the button asks for a
// second click first, like permanent delete; unlike delete, a quick double click counts.
async function leave(id, status, button) {
  if (status?.closesOnLeave && !confirmClick(button, LEAVE_CONFIRM, WARN_ICON, 0)) return
  button.disabled = true
  const { ok, data } = await api(`/api/sessions/${id}/chat/leave`)
  button.disabled = false
  if (!ok) return toast(data.error ?? 'Could not leave this chat')
  if (current?.id === id) showChat(data)
  else setRowChat(id, data)
}

async function joinCurrent() {
  if (!current || current.fresh || current.joining || isChatting(current.chat) || joinState(current.chat) === 'leaving') return current?.chat
  const session = current
  session.joining = true
  session.focusOnJoin = true
  const { ok, data } = await api(`/api/sessions/${session.id}/chat/join`)
  session.joining = false
  if (!ok) {
    toast(data.error ?? 'Could not join this session')
    return null
  }
  if (current === session) showChat(data)
  else setRowChat(session.id, data)
  return data
}

function composeMessage() {
  return [annotator.notesText(), prompt.text().trim()].filter(Boolean).join('\n\n---\n\n')
}

async function sendMessage() {
  if (!current || sending) return
  if (current.fresh) return startNew()
  if (annotator.blocked()) return expand()
  const text = composeMessage()
  if (!text) return
  const session = current
  sending = true
  els.send.disabled = true
  const joined = isChatting(session.chat) ? session.chat : await joinCurrent()
  const { ok, data } = isChatting(joined)
    ? await api(`/api/sessions/${session.id}/chat/messages`, { text })
    : { ok: false, data: {} }
  sending = false
  if (current === session) showChat(ok ? data : session.chat)
  if (!ok) return data.error && toast(data.error)
  if (current !== session) return
  annotator.clear()
  prompt.clear()
  collapse()
  focusPrompt()
}

function saveDraft() {
  if (!current) return
  const text = prompt.text()
  if (text.trim()) localStorage.setItem(DRAFT_STORE + current.id, text)
  else localStorage.removeItem(DRAFT_STORE + current.id)
}

function paintChip() {
  const count = current ? annotator.count(current.id) : 0
  const edits = current ? annotator.edits(current.id) : 0
  els.notesChip.hidden = !(count || edits) || expanded
  els.notesChip.textContent = [count && `${count} note${count === 1 ? '' : 's'}`, edits && `${edits} edited repl${edits === 1 ? 'y' : 'ies'}`]
    .filter(Boolean)
    .join(', ')
  els.notesChip.title = "Notes on and edits to Claude's replies. They go out with your message. Click to see them"
  paintNoted()
}

function paintExpand() {
  els.expand.innerHTML = expanded ? COLLAPSE_ICON : EXPAND_ICON
  els.expand.title = expanded ? `Back to reading. ${hint('Mod+G')}` : `Take notes on the reply in view, where it stands. ${hint('Mod+G')}`
  els.expand.setAttribute('aria-pressed', String(expanded))
}

// The reply the reading view is on: none at the bottom, which means the last; otherwise the reply across the middle of
// the view, or the one nearest to it.
function replyInView() {
  if (!current || nearBottom()) return undefined
  const area = viewport()
  const middle = (area.top + area.bottom) / 2
  let best
  let distance = Infinity
  for (const article of els.entries.querySelectorAll(':scope > article.reply')) {
    const { top, bottom } = article.getBoundingClientRect()
    if (bottom < area.top) continue
    if (top > area.bottom) break
    const away = top > middle ? top - middle : bottom < middle ? middle - bottom : 0
    if (away < distance) [best, distance] = [article, away]
  }
  return best ? replyOf(best) : undefined
}

// Where a click in a reply landed, for the notes view to find the same text: the text node under the pointer and the
// offset in it.
function spotAt(event, article) {
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY)
  const range = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY)
  const node = caret?.offsetNode ?? range?.startContainer
  const offset = caret?.offset ?? range?.startOffset ?? 0
  if (!node || node.nodeType !== Node.TEXT_NODE || !article.contains(node)) return undefined
  return { part: article.dataset.id, text: node.textContent, offset, y: heightOf(node, Math.min(offset, node.length - 1)) ?? event.clientY }
}

// The texts of these articles that are in view, for the notes view to put one of them back where it was.
function spotsOf(articles) {
  const area = viewport()
  return articles
    .flatMap((article) => textInView(article.querySelector(':scope > .body'), area).map((spot) => ({ ...spot, part: article.dataset.id })))
    .sort((a, b) => a.away - b.away)
}

// How the reading view lays out the reply in the notes view, for the notes view to do the same: the column widths of
// its tables, the heights of its code blocks, and the space between one message and the next.
function tableWidths() {
  return shownArticles().flatMap((article) =>
    [...article.querySelectorAll(':scope > .body table')].map((table) => [...table.rows[0].cells].map((cell) => cell.getBoundingClientRect().width)),
  )
}

function codeHeights() {
  return shownArticles().flatMap((article) =>
    [...article.querySelectorAll(':scope > .body figure.code')].map((figure) => ({ height: figure.getBoundingClientRect().height, diagram: figure.classList.contains('mermaid') })),
  )
}

const spaces = new Map()
const MESSAGE_GAP = 70

function messageBreaks(starts) {
  const shown = shownArticles()
  return shown.slice(1).map((article, index) => {
    const above = shown[index]
    if (!above.classList.contains('morphed') && !article.classList.contains('morphed')) {
      const top = article.querySelector(':scope > .body').firstElementChild?.getBoundingClientRect().top
      const bottom = above.querySelector(':scope > .body').lastElementChild?.getBoundingClientRect().bottom
      if (top > bottom) spaces.set(article.dataset.id, top - bottom)
    }
    return { at: starts[index + 1], gap: spaces.get(article.dataset.id) ?? MESSAGE_GAP }
  })
}

function viewport() {
  const area = els.reading.getBoundingClientRect()
  const docked = !els.dock.hidden && !inNotes()
  const bottom = docked ? Math.min(area.bottom, els.dock.getBoundingClientRect().top) : area.bottom
  return { left: area.left, right: area.right, top: area.top, bottom }
}

function shownArticles() {
  const ids = new Set(annotator.shownKey().split(' ').filter(Boolean))
  return [...els.entries.querySelectorAll(':scope > article')].filter((article) => ids.has(article.dataset.id))
}

function place() {
  if (!expanded) return
  const shown = shownArticles()
  for (const article of els.entries.querySelectorAll(':scope > article')) article.classList.toggle('morphed', shown.includes(article))
  if (shown.length) {
    if (annotator.panel.nextElementSibling !== shown[0]) shown[0].before(annotator.panel)
  } else if (annotator.panel.parentElement !== els.entries) {
    els.entries.append(annotator.panel)
  }
  if (els.dock.parentElement !== annotator.panel) moveDock(annotator.panel)
  annotator.measure()
}

// The message box belongs to the notes view while it is open: it leaves the bottom of the screen and sits under the
// notes, so the view reads as the prompt grown around the reply. It goes back when the view closes.
function inNotes() {
  return els.dock.classList.contains('in-notes')
}

function moveDock(parent) {
  const inside = parent === annotator.panel
  if (inside) parent.append(els.dock)
  else els.draft.after(els.dock)
  els.dock.classList.toggle('in-notes', inside)
  els.dock.classList.remove('arrived')
  void els.dock.offsetWidth
  els.dock.classList.add('arrived')
  scheduleToBottom()
}

function atBottom() {
  return els.reading.scrollHeight - els.reading.scrollTop - els.reading.clientHeight < 4
}

function stickToBottom() {
  els.reading.scrollTop = els.reading.scrollHeight
  pinned = true
}

// Opens a link of the notes view through the same link in the reply it stands in for, so it goes where a click in the
// reading view would. A web link the reply no longer has opens by its address.
function openLink({ url, label }) {
  const path = (value) => {
    const bare = value.replace(/^file:\/\/(localhost)?/i, '')
    const target = bare.startsWith('/') ? bare.split('#')[0] : bare
    try {
      return decodeURI(target)
    } catch {
      return target
    }
  }
  const plain = (text) => text.replace(/[\\`*_~]/g, '').trim()
  const links = shownArticles().flatMap((article) => [...article.querySelectorAll('.body a[href]')])
  const same = links.filter((link) => path(link.classList.contains('local') ? link.title : link.getAttribute('href')) === path(url))
  const named = (link) => plain(link.textContent) === plain(label)
  const link = same.find(named) ?? same[0] ?? links.find(named)
  if (link) link.click()
  else if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
}

function unplace() {
  for (const article of els.entries.querySelectorAll(':scope > article.morphed')) article.classList.remove('morphed')
  if (els.dock.parentElement === annotator.panel) moveDock(els.reading)
  annotator.panel.remove()
}

// Opens the notes view where the reply stands: the last reply, or the one named, also while the view is open on another
// reply. A spot from a click on the reply selects there, as a click in the notes view would.
async function expand(target, spot) {
  if (!current || current.meta?.archivedAt || expanding) return
  if (expanded && !target) return
  const session = current
  expanding = true
  await ensureReply(target ?? replies(session.id).at(-1)?.id)
  expanding = false
  if (current !== session) return
  const opening = !expanded
  const spots = spotsOf(replyArticles(target ?? replies(session.id).at(-1)?.id))
  if (spot) spots.unshift(spot)
  expanded = true
  annotator.open(target)
  const stick = opening && annotator.onLast() && nearBottom()
  const anchor = shownArticles()[0]
  const before = anchor?.getBoundingClientRect().top
  place()
  if (annotator.hold(spots)) pinned = atBottom()
  else if (stick) stickToBottom()
  else if (anchor) els.reading.scrollTop += annotator.panel.getBoundingClientRect().top - before
  if (spot) annotator.pointAt(spot)
  if (!opening) return
  paintExpand()
  paintChip()
  if (isChatting(current.chat)) focusPrompt()
  else joinCurrent()
}

function collapse() {
  if (!expanded) return
  expanded = false
  const stick = nearBottom()
  const anchor = annotator.panel.isConnected ? annotator.panel.getBoundingClientRect().top : null
  const first = els.entries.querySelector(':scope > article.morphed')
  const release = annotator.release()
  unplace()
  const off = release((id) => els.entries.querySelector(`:scope > article[data-id="${CSS.escape(id)}"] > .body`))
  if (off !== null) els.reading.scrollTop += off
  else if (stick) stickToBottom()
  else if (first && anchor !== null) els.reading.scrollTop += first.getBoundingClientRect().top - anchor
  paintExpand()
  paintChip()
  focusPrompt()
}

async function rowAction(button) {
  if (button.dataset.action === 'join') return toggleJoin(button)
  if (button.dataset.action === 'delete') return deleteAction(button)
  const id = button.dataset.id
  const session = sessions.find((s) => s.id === id)
  button.disabled = true
  const { ok, data } = await api(`/api/sessions/${id}/${button.dataset.action}`)
  if (!ok) {
    button.disabled = false
    return toast(data.message || data.error || 'That did not work')
  }
  if (button.dataset.action === 'archive') toast(`Archived ${session?.title ?? id}`, 'Undo', () => restore(id))
  else toast(`Unarchived ${session?.title ?? id}`)
  await loadSessions()
}

async function restore(id) {
  const { ok, data } = await api(`/api/sessions/${id}/restore`)
  toast(ok ? 'Unarchived' : data.message || data.error || 'Could not unarchive')
  await loadSessions()
}

// Edits a session's name in place, in its sidebar row or the header. Enter or leaving the field renames, Esc cancels.
function startRename(element, id) {
  if (renaming || view !== 'live') return
  const before = sessions.find((s) => s.id === id)?.title ?? (current?.id === id ? current.meta?.title : '') ?? ''
  const input = document.createElement('input')
  input.className = 'rename'
  input.value = before
  input.maxLength = MAX_NAME_CHARS
  input.spellcheck = false
  input.setAttribute('aria-label', 'Session name')
  renaming = { element, id }
  element.replaceChildren(input)
  input.focus()
  input.select()
  let done = false
  const finish = async (save) => {
    if (done) return
    done = true
    const name = input.value.replace(/\s+/g, ' ').trim()
    const changed = save && name && name !== before
    renaming = null
    element.textContent = changed ? name : before
    if (!changed) return renderSessions()
    const { ok, data } = await api(`/api/sessions/${id}/rename`, { name })
    if (!ok) {
      toast(data.error ?? 'Could not rename this session')
      return applyTitle(id, before)
    }
    applyTitle(id, data.title ?? name)
  }
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    void finish(event.key === 'Enter')
  })
  input.addEventListener('blur', () => void finish(true))
}

function applyTitle(id, title) {
  const session = sessions.find((s) => s.id === id)
  if (session) session.title = title
  if (current?.id === id && current.meta) updateHeader({ ...current.meta, title })
  renderSessions()
}

function toast(text, actionLabel, action) {
  clearTimeout(toastTimer)
  els.toastText.textContent = text
  els.toastAction.hidden = !actionLabel
  els.toastAction.textContent = actionLabel ?? ''
  els.toastAction.onclick = action
    ? () => {
        els.toast.hidden = true
        action()
      }
    : null
  els.toast.hidden = false
  toastTimer = setTimeout(() => (els.toast.hidden = true), TOAST_MS)
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    document.body.append(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
}

async function copyMarkdown(article) {
  if (sources.has(article)) return copyText(sources.get(article))
  const text = ensureMarkdown([article]).then(() => sources.get(article) ?? '')
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })])
  } catch {
    await copyText(await text)
  }
}

function flash(button) {
  button.classList.add('done')
  setTimeout(() => button.classList.remove('done'), 1200)
}

document.addEventListener('click', async (event) => {
  if (event.target.closest('input.rename')) return event.preventDefault()
  const copyEntry = event.target.closest('button.copy-entry')
  if (copyEntry) {
    await copyMarkdown(copyEntry.closest('article'))
    return flash(copyEntry)
  }
  const notesEntry = event.target.closest('button.notes-entry')
  if (notesEntry) return expand(replyOf(notesEntry.closest('article')))
  const forClaude = event.target.closest('button.for-claude')
  if (forClaude) {
    const text = forClaude.nextElementSibling
    text.hidden = !text.hidden
    return forClaude.setAttribute('aria-expanded', String(!text.hidden))
  }
  const header = event.target.closest('.entry.rollable > header')
  if (header) return toggleRoll(header.parentElement)
  const preview = event.target.closest('.entry.rolled > .body')
  if (preview && !event.target.closest('a, button') && !getSelection().toString()) return toggleRoll(preview.parentElement)
  // A click anywhere on inline code in the reading view copies it. Not in a link, and not when the click ends a selection.
  const inline = !expanded && event.target.closest('#entries .body :not(pre, a) > code')
  if (inline && !getSelection().toString()) {
    await copyText(inline.textContent)
    inline.classList.remove('copied')
    void inline.offsetWidth
    inline.classList.add('copied')
    return setTimeout(() => inline.classList.remove('copied'), 1200)
  }
  const reply = expanded && event.target.closest('#entries > article.reply > .body')
  if (reply && !event.target.closest('a, button, summary') && !getSelection().toString()) {
    if (annotator.blocked()) return
    const article = reply.parentElement
    return expand(replyOf(article), spotAt(event, article))
  }
  const decision = event.target.closest('.ask button[data-decision]')
  if (decision) return decide(decision)
  const rowButton = event.target.closest('button.row-action')
  if (rowButton) return rowAction(rowButton)
  const tab = event.target.closest('button.tab')
  if (tab) {
    view = tab.dataset.view
    for (const other of document.querySelectorAll('button.tab')) other.classList.toggle('active', other === tab)
    return loadSessions()
  }
  const button = event.target.closest('button.copy')
  if (!button) return
  await copyText(button.parentElement.querySelector('code').textContent)
  flash(button)
})

// Stopped before it replies, Claude hands your prompt back: the server takes it off the page and it returns to the
// message box, ahead of anything you typed since.
els.stop.addEventListener('click', async () => {
  if (!current) return
  const session = current
  const { ok, data } = await api(`/api/sessions/${session.id}/chat/interrupt`)
  if (!ok) return data.error && toast(data.error)
  if (current !== session || !data.restored) return
  const typed = prompt.text().trim()
  prompt.view.dispatch({ changes: { from: 0, to: prompt.view.state.doc.length, insert: [data.restored.trim(), typed].filter(Boolean).join('\n\n') } })
  focusPrompt()
})
els.leave.innerHTML = LEAVE_ICON
els.leave.addEventListener('click', () => current && leave(current.id, current.chat, els.leave))
els.sendOrbit.addEventListener('mouseleave', () => disarm(els.leave))
window.addEventListener('resize', placeOrbit)
els.terminalToggle.addEventListener('click', () => {
  setTerminal(!terminalOpen)
  if (terminalOpen) terminal.focus()
})
els.chatAttach.innerHTML = COPY_ICON
els.chatAttach.addEventListener('click', async () => {
  if (!current?.chat?.attach) return
  await copyText(current.chat.attach)
  toast('Attach command copied')
})
els.compose.addEventListener('submit', (event) => {
  event.preventDefault()
  sendMessage()
})
els.compose.addEventListener('click', (event) => {
  if (els.compose.classList.contains('off') && !event.target.closest('button')) joinCurrent()
})
els.expand.addEventListener('click', () => (expanded ? collapse() : expand(replyInView())))
els.notesChip.addEventListener('click', () => expand())
document.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'g' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    if (!current || current.fresh) return
    event.preventDefault()
    return expanded ? collapse() : expand(replyInView())
  }
  if (expanded && event.key.toLowerCase() === 'm' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault()
    return annotator.toggleLook()
  }
  // Esc stops Claude, as in the terminal. Keys that close something first (a note box, a selection, a rename) never
  // get here, and the terminal panel keeps its keys to itself.
  if (event.key === 'Escape' && !event.defaultPrevented && current && !els.stop.hidden) {
    event.preventDefault()
    els.stop.click()
  }
})
paintExpand()

async function showVersion() {
  const info = await fetch('/api/version')
    .then((response) => response.json())
    .catch(() => null)
  if (!info?.version) return
  const footer = $('version')
  const after = info.ahead ? `, ${info.ahead} commit${info.ahead === 1 ? '' : 's'} after the v${info.version} tag` : ''
  footer.textContent = [`v${info.version}${info.ahead ? `+${info.ahead}` : ''}`, info.commit, info.changed ? 'local changes' : ''].filter(Boolean).join(' · ')
  footer.title = `code-web-companion ${info.version}${after}${info.commit ? `, commit ${info.commit} from ${info.date}` : ''}${info.changed ? ', with uncommitted changes' : ''}`
}

let toBottomFrame = 0
function scheduleToBottom() {
  if (toBottomFrame) return
  toBottomFrame = requestAnimationFrame(() => {
    toBottomFrame = 0
    paintToBottom()
  })
}

// The arrow leads to the bottom, or in the notes view to the message box, wherever the view put it.
function paintToBottom() {
  const area = viewport()
  const far =
    Boolean(current) &&
    (inNotes()
      ? els.dock.getBoundingClientRect().bottom > area.bottom + 4
      : els.reading.scrollHeight - els.reading.scrollTop - els.reading.clientHeight > TO_BOTTOM_PX)
  els.toBottom.hidden = !far
  if (!far) return
  els.toBottom.style.left = `${(area.left + area.right) / 2}px`
  els.toBottom.style.top = `${area.bottom - TO_BOTTOM_GAP}px`
}

els.toBottom.innerHTML = DOWN_ICON
els.toBottom.addEventListener('click', () => {
  if (!inNotes()) return els.reading.scrollTo({ top: els.reading.scrollHeight, behavior: 'smooth' })
  const gap = els.dock.getBoundingClientRect().bottom - viewport().bottom + TO_BOTTOM_GAP / 2
  els.reading.scrollBy({ top: gap, behavior: 'smooth' })
})
els.older.addEventListener('click', () => void loadOlder())
new IntersectionObserver((items) => items.some((item) => item.isIntersecting) && void loadOlder(), {
  root: els.reading,
  rootMargin: `${OLDER_MARGIN_PX}px 0px 0px 0px`,
}).observe(els.older)
els.reading.addEventListener(
  'scroll',
  () => {
    pinned = atBottom()
    scheduleToBottom()
  },
  { passive: true },
)
new ResizeObserver(scheduleToBottom).observe(els.reading)
new ResizeObserver(scheduleToBottom).observe(els.dock)
new ResizeObserver(scheduleToBottom).observe(els.entries)
new ResizeObserver(() => expanded && pinned && (els.reading.scrollTop = els.reading.scrollHeight)).observe(annotator.panel)

els.filter.addEventListener('input', renderSessions)
els.newSession.innerHTML = PLUS_ICON
els.newSession.addEventListener('click', () => {
  if (view !== 'live') document.querySelector('button.tab[data-view="live"]')?.click()
  location.hash = NEW_ID
})
els.sessions.addEventListener('dblclick', (event) => {
  const title = event.target.closest('.row .t')
  if (title) startRename(title, title.closest('.row').dataset.id)
})
els.title.addEventListener('dblclick', () => {
  if (current?.meta && !current.fresh && !current.meta.archivedAt) startRename(els.title, current.id)
})
window.addEventListener('hashchange', () => open(selectedId()))

let hiddenAt = document.hidden ? Date.now() : 0
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return void (hiddenAt = Date.now())
  const away = hiddenAt ? Date.now() - hiddenAt : 0
  hiddenAt = 0
  if (away < AWAY_MS) return
  report('tab', `back after ${Math.round(away / 60_000)} min away`)
  void refreshToken('back after a while').catch(() => undefined)
})

token = (await (await fetch('/api/token')).json()).token
report('tab', 'loaded', '')
void showVersion()
await loadSessions()
open(selectedId())
setInterval(loadSessions, REFRESH_MS)
