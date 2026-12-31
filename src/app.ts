import { readFile, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { archiveSession, restoreSession } from './archive.ts'
import { serviceEnvironment } from './chat/launch.ts'
import { ChatRegistry } from './chat/registry.ts'
import type { Decision } from './chat/types.ts'
import type { Config } from './config.ts'
import { deleteSession } from './delete.ts'
import { logError, logEvent } from './log.ts'
import { createRenderer } from './render/markdown.ts'
import { cleanName, MAX_NAME_CHARS, renameClosed } from './rename.ts'
import { createToken, localOnly } from './security.ts'
import { tmuxRoutes } from './tmux-web/routes.ts'
import { TmuxWeb } from './tmux-web/server.ts'
import { FollowerPool, type FollowerEvent } from './transcript/follower.ts'
import { openSessions, VIEWER_ENTRYPOINT, type OpenSession } from './transcript/open.ts'
import { isSessionId, SessionIndex } from './transcript/sessions.ts'
import type { RenderedEntry, SessionMeta } from './transcript/types.ts'
import { readVersion } from './version.ts'

const HEARTBEAT_MS = 20_000
const MAX_MESSAGE_CHARS = 200_000
const PAGE_ENTRIES = 100
const PAGE_MAX_ENTRIES = 400
const MAX_MARKDOWN_IDS = 500
const PAGE_LOG_AREA = /^[a-z]{1,16}$/
const PAGE_LOG_ID = /^[\w.:-]{1,64}$/
const PAGE_LOG_CHARS = 300
const PAGE_LOG_PER_MINUTE = 60
const REFUSED_LOG_PER_MINUTE = 30
const MAX_FOLDERS = 30
const TRANSCRIPT_WAIT_MS = 15_000
const TRANSCRIPT_POLL_MS = 300

type WireEntry = Omit<RenderedEntry, 'markdown'> & { markdown?: string }

export interface Viewer {
  app: Hono
  chats: ChatRegistry
}

export async function createApp(config: Config): Promise<Viewer> {
  const index = new SessionIndex(config.projectsDir, config.archiveDir, config.sessionLimit)
  const pool = new FollowerPool(createRenderer({ wslDistro: config.wslDistro }), config.pollMs)
  const tmuxWeb = new TmuxWeb(config.tmuxBin, config.tmuxSocket, serviceEnvironment())
  const chats = new ChatRegistry(config, tmuxWeb)
  void chats.adopt().catch((error) => logError('chat adopt', '', error instanceof Error ? error.message : String(error)))
  const token = createToken()
  const hljsCss = await readFile(createRequire(import.meta.url).resolve('highlight.js/styles/github-dark.css'), 'utf8')
  const publicDir = path.relative(process.cwd(), path.join(config.appRoot, 'public')) || '.'
  const version = await readVersion(config.appRoot)
  logEvent('server', '', `started v${version.version}${version.ahead ? `+${version.ahead}` : ''} at ${version.commit}${version.changed ? ' with local changes' : ''}`)
  const pageLog = rateLimit(PAGE_LOG_PER_MINUTE, 60_000)

  const shown = (folder: string) => (config.hostHome && folder.startsWith(config.hostHome) ? `~${folder.slice(config.hostHome.length)}` : folder)

  const folderOf = async (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return ''
    const typed = value.trim()
    const home = typed === '~' || typed.startsWith('~/')
    if (!home && !path.isAbsolute(typed)) return ''
    const folder = path.resolve(home ? path.join(config.hostHome, typed.slice(1)) : typed)
    return (await stat(folder).catch(() => undefined))?.isDirectory() ? folder : ''
  }

  const transcriptOf = async (id: string) => {
    const until = Date.now() + TRANSCRIPT_WAIT_MS
    while (Date.now() < until) {
      if (await index.get(id)) return true
      await new Promise((resolve) => setTimeout(resolve, TRANSCRIPT_POLL_MS))
    }
    return false
  }

  const describe = (meta: SessionMeta, open: Map<string, OpenSession[]>) => {
    const processes = open.get(meta.id) ?? []
    const elsewhere = processes.filter((entry) => entry.entrypoint !== VIEWER_ENTRYPOINT)
    return {
      id: meta.id,
      title: meta.title,
      cwd: shown(meta.cwd),
      updated: new Date(meta.mtimeMs).toISOString(),
      size: meta.size,
      transcript: meta.path,
      archivedAt: meta.archivedAt ?? null,
      open: elsewhere.length ? (elsewhere.find((entry) => entry.status !== 'idle') ?? elsewhere[0])?.status ?? 'idle' : null,
      chat: chats.summary(meta.id),
      context: meta.context.tokens || null,
      estimated: meta.context.estimated,
      window: config.contextWindow,
    }
  }

  const sessionFor = async (c: Context) => {
    const id = c.req.param('id') ?? ''
    return { id, meta: await index.get(id) }
  }

  const app = new Hono()
  const refusedLog = rateLimit(REFUSED_LOG_PER_MINUTE, 60_000)
  app.use('*', localOnly(token, (reason, method, path) => refusedLog() && logEvent('request', '', `refused ${method} ${path}: ${reason}`)))

  app.get('/healthz', (c) => c.text('ok'))
  app.get('/api/token', (c) => c.json({ token }))
  app.get('/api/version', (c) => c.json(version))

  app.get('/api/sessions', async (c) => {
    const [sessions, open] = await Promise.all([index.list(), openSessions(config.registryDir)])
    return c.json({ sessions: sessions.map((meta) => describe(meta, open)) })
  })

  app.get('/api/folders', async (c) => {
    const recent = [...new Set((await index.list()).map((meta) => meta.cwd).filter(Boolean))].slice(0, MAX_FOLDERS)
    const present = await Promise.all(recent.map(async (folder) => ((await stat(folder).catch(() => undefined))?.isDirectory() ? shown(folder) : '')))
    return c.json({ folders: present.filter(Boolean) })
  })

  app.post('/api/sessions/new', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { cwd?: unknown; text?: unknown }
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text || text.length > MAX_MESSAGE_CHARS) return c.json({ error: 'empty or oversized message' }, 400)
    const cwd = await folderOf(body.cwd)
    if (!cwd) return c.json({ error: 'Pick a folder that exists, written as a full path or starting with ~/.' }, 400)
    try {
      const id = await chats.create(cwd, text)
      if (!(await transcriptOf(id))) {
        return refuse(c, 'new session', `Claude took the message, but its transcript did not appear in ${TRANSCRIPT_WAIT_MS / 1000} seconds. Claude keeps running in tmux-web as cc-${id.slice(0, 8)}.`)
      }
      return c.json({ id })
    } catch (error) {
      return refuse(c, 'new session', error)
    }
  })

  app.post('/api/sessions/:id/rename', async (c) => {
    const { id, meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    if (meta.archivedAt) return c.json({ error: 'Unarchive this session before renaming it.' }, 409)
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown }
    const name = cleanName(body.name)
    if (!name) return c.json({ error: `A name needs 1 to ${MAX_NAME_CHARS} characters.` }, 400)
    try {
      if (await chats.rename(id, name)) {
        logEvent('session', id, 'renamed with /rename in its pane')
        return c.json({ ok: true, title: name })
      }
      const result = await renameClosed(meta, config.projectsDir, name)
      if (!result.ok) return refuse(c, 'rename', result.message)
      logEvent('session', id, 'renamed in its transcript')
      return c.json({ ok: true, title: name })
    } catch (error) {
      return refuse(c, 'rename', error)
    }
  })

  app.get('/api/archived', async (c) => {
    const sessions = await index.archived()
    return c.json({ sessions: sessions.map((meta) => describe(meta, new Map())) })
  })

  app.get('/api/sessions/:id/events', async (c) => {
    const { id, meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    const follower = pool.acquire(meta.path)
    const open = await openSessions(config.registryDir)
    return streamSSE(c, async (stream) => {
      let chain = Promise.resolve()
      const send = (event: string, data: unknown) => {
        chain = chain.then(() => stream.writeSSE({ event, data: JSON.stringify(data) })).catch(() => undefined)
      }
      const forward = (event: FollowerEvent) => (event.type === 'reset' ? send('reset', pageBefore(event.entries, event.entries.length)) : send(event.type, event))
      const pending: FollowerEvent[] = []
      let live = false
      const unsubscribe = follower.subscribe((event) => (live ? forward(event) : pending.push(event)))
      const unchat = chats.subscribe(id, (status) => send('chat', status))
      const heartbeat = setInterval(() => send('ping', {}), HEARTBEAT_MS)
      const closed = new Promise<void>((resolve) => stream.onAbort(resolve))
      const opened = Date.now()
      try {
        const { entries, context } = await follower.snapshot()
        const page = pageBefore(entries, entries.length)
        send('snapshot', { meta: describe(meta, open), ...page, context: context.tokens, estimated: context.estimated })
        send('chat', chats.status(id))
        live = true
        for (const event of pending) forward(event)
        logEvent('session', id, `page opened it: ${page.entries.length} of ${entries.length} entries sent`)
        await closed
      } finally {
        logEvent('session', id, `page closed it after ${Math.round((Date.now() - opened) / 1000)} s`)
        clearInterval(heartbeat)
        unsubscribe()
        unchat()
      }
    })
  })

  app.get('/api/sessions/:id/entries', async (c) => {
    const { meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    const before = Number(c.req.query('before'))
    if (!Number.isInteger(before)) return c.json({ error: 'invalid position' }, 400)
    const { entries } = await pool.acquire(meta.path).snapshot()
    const end = entries.findIndex((entry) => entry.seq >= before)
    return c.json(pageBefore(entries, end < 0 ? entries.length : end))
  })

  app.get('/api/sessions/:id/markdown', async (c) => {
    const { meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    const ids = (c.req.query('ids') ?? '').split(',').filter(Boolean).slice(0, MAX_MARKDOWN_IDS)
    return c.json({ markdown: await pool.acquire(meta.path).markdown(ids) })
  })

  app.post('/api/log', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { area?: unknown; id?: unknown; message?: unknown }
    const area = typeof body.area === 'string' && PAGE_LOG_AREA.test(body.area) ? body.area : ''
    const message = typeof body.message === 'string' ? body.message.slice(0, PAGE_LOG_CHARS) : ''
    if (!area || !message) return c.json({ error: 'invalid log line' }, 400)
    if (!pageLog()) return c.json({ error: 'too many log lines' }, 429)
    logEvent(`page ${area}`, typeof body.id === 'string' && PAGE_LOG_ID.test(body.id) ? body.id : '', message)
    return c.json({ ok: true })
  })

  app.post('/api/sessions/:id/archive', async (c) => {
    const { id, meta } = await sessionFor(c)
    if (!meta || meta.archivedAt) return c.json({ error: 'unknown or already archived session' }, 404)
    if (chats.joined().has(id)) return refuse(c, 'archive', 'Leave the chat before archiving it.')
    if ((await openSessions(config.registryDir)).has(id)) return refuse(c, 'archive', 'Close this session in its terminal before archiving it.')
    const result = await archiveSession(meta, config)
    if (!result.ok) logError('archive', id, result.message)
    return c.json(result, result.ok ? 200 : 409)
  })

  app.post('/api/sessions/:id/delete', async (c) => {
    const { id, meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    if (chats.joined().has(id)) return refuse(c, 'delete', 'Leave the chat before deleting it.')
    if ((await openSessions(config.registryDir)).has(id)) return refuse(c, 'delete', 'Close this session in its terminal before deleting it.')
    const result = await deleteSession(meta, config)
    if (!result.ok) logError('delete', id, result.message)
    return result.ok ? c.json(result) : c.json({ error: result.message }, 409)
  })

  app.post('/api/sessions/:id/restore', async (c) => {
    const id = c.req.param('id')
    if (!isSessionId(id)) return c.json({ error: 'unknown session' }, 404)
    const result = await restoreSession(id, config)
    if (!result.ok) logError('unarchive', id, result.message)
    return c.json(result, result.ok ? 200 : 409)
  })

  app.post('/api/sessions/:id/chat/join', async (c) => {
    const { id, meta } = await sessionFor(c)
    if (!meta) return c.json({ error: 'unknown session' }, 404)
    if (meta.archivedAt) return c.json({ error: 'Unarchive this session before chatting in it.' }, 409)
    if (!meta.cwd) return c.json({ error: 'This session has no working folder to resume in.' }, 409)
    logEvent('chat', id, 'join asked from the page')
    void chats.join(id, meta.cwd)
    return c.json(chats.status(id))
  })

  app.post('/api/sessions/:id/chat/leave', async (c) => {
    try {
      return c.json(await chats.leave(c.req.param('id')))
    } catch (error) {
      return refuse(c, 'leave', error)
    }
  })

  app.post('/api/sessions/:id/chat/messages', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown }
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text || text.length > MAX_MESSAGE_CHARS) return c.json({ error: 'empty or oversized message' }, 400)
    try {
      const status = await chats.send(c.req.param('id'), text)
      logEvent('chat', c.req.param('id'), `message sent from the page: ${text.length} characters`)
      return c.json(status)
    } catch (error) {
      return refuse(c, 'send', error)
    }
  })

  // Stopped before it replies, Claude Code puts your prompt back in its input box and writes nothing more. The page
  // follows: the prompt leaves the page and comes back to the message box, and Claude's box is emptied so the next
  // message does not land on top of it.
  app.post('/api/sessions/:id/chat/interrupt', async (c) => {
    try {
      const { id, meta } = await sessionFor(c)
      const { status, stopped } = await chats.interrupt(id)
      const follower = stopped && meta ? pool.acquire(meta.path) : null
      const last = follower ? await follower.lastPrompt() : null
      if (!follower || !last) return c.json(status)
      await chats.clearInput(id)
      follower.withdraw(last.record)
      logEvent('chat', id, 'stopped before a reply: prompt handed back to the message box')
      return c.json({ ...status, restored: last.text })
    } catch (error) {
      return refuse(c, 'stop', error)
    }
  })

  app.post('/api/sessions/:id/chat/asks/:askId', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { behavior?: unknown; answers?: unknown; message?: unknown }
    const decision = toDecision(body)
    if (!decision) return c.json({ error: 'invalid decision' }, 400)
    const ok = chats.respond(c.req.param('id'), c.req.param('askId'), decision)
    return ok ? c.json({ ok }) : c.json({ error: 'That request is no longer waiting.' }, 404)
  })

  app.route('/api/tmux', tmuxRoutes(tmuxWeb))

  app.get('/vendor/hljs.css', (c) => c.body(hljsCss, 200, { 'content-type': 'text/css; charset=utf-8' }))

  app.use(
    '/*',
    async (c, next) => {
      await next()
      c.header('cache-control', 'no-cache')
    },
    serveStatic({ root: publicDir }),
  )

  return { app, chats }
}

function pageBefore(entries: RenderedEntry[], end: number): { entries: WireEntry[]; older: boolean } {
  let start = Math.max(0, end - PAGE_ENTRIES)
  while (start > 0 && entries[start]?.kind !== 'prompt' && end - start < PAGE_MAX_ENTRIES) start--
  return { entries: entries.slice(start, end).map(lean), older: start > 0 }
}

function lean(entry: RenderedEntry): WireEntry {
  if (entry.kind === 'prompt') return entry
  const { seq, id, kind, ts, label, lines, rows, html } = entry
  return { seq, id, kind, ts, label, lines, rows, html }
}

function rateLimit(limit: number, windowMs: number): () => boolean {
  let start = 0
  let count = 0
  return () => {
    const now = Date.now()
    if (now - start > windowMs) {
      start = now
      count = 0
    }
    return ++count <= limit
  }
}

function refuse(c: Context, action: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  logError(action, c.req.param('id') ?? '', message)
  return c.json({ error: message }, 409)
}

function toDecision(body: { behavior?: unknown; answers?: unknown; message?: unknown }): Decision | undefined {
  if (body.behavior !== 'allow' && body.behavior !== 'deny') return undefined
  const decision: Decision = { behavior: body.behavior }
  if (typeof body.message === 'string') decision.message = body.message
  if (body.answers && typeof body.answers === 'object') {
    const answers = Object.entries(body.answers as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    decision.answers = Object.fromEntries(answers)
  }
  return decision
}
