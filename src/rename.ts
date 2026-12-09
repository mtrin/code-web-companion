import { appendFile, mkdir, open, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { liveFiles } from './archive.ts'
import type { SessionMeta } from './transcript/types.ts'

export const MAX_NAME_CHARS = 120
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g

// A session name as Claude Code's /rename takes it: one line, trimmed, or '' when nothing is left.
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const name = value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
  return name.length > MAX_NAME_CHARS ? '' : name
}

// Renames a session no Claude is running, writing what /rename writes: a custom-title and an agent-name record at the
// end of the transcript, and custom-title.json in the session's own folder.
export async function renameClosed(meta: SessionMeta, projectsDir: string, name: string): Promise<{ ok: boolean; message: string }> {
  const files = liveFiles(meta, projectsDir)
  if (!files) return { ok: false, message: 'This transcript is not where a session should be, so it was left alone.' }
  const [transcript = '', folder = ''] = files
  const records = [
    { type: 'custom-title', customTitle: name, sessionId: meta.id },
    { type: 'agent-name', agentName: name, sessionId: meta.id },
  ]
  const lead = (await endsWithNewline(transcript)) ? '' : '\n'
  await appendFile(transcript, lead + records.map((record) => `${JSON.stringify(record)}\n`).join(''))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await writeFile(path.join(folder, 'custom-title.json'), JSON.stringify({ customTitle: name, by: 'user', at: new Date().toISOString() }), { mode: 0o600 })
  return { ok: true, message: `renamed ${meta.id}` }
}

async function endsWithNewline(file: string): Promise<boolean> {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    if (!size) return true
    const last = Buffer.alloc(1)
    await handle.read(last, 0, 1, size - 1)
    return last[0] === 0x0a
  } finally {
    await handle.close()
  }
}
