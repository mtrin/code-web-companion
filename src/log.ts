import { appendFile, mkdir, rename, stat } from 'node:fs/promises'
import path from 'node:path'

const MAX_BYTES = 1024 * 1024
const MAX_MESSAGE_CHARS = 1000

let file = ''
let size = 0
let queue: Promise<void> = Promise.resolve()

export async function openLog(target: string): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true })
  size = (await stat(target).catch(() => undefined))?.size ?? 0
  file = target
}

export function logEvent(area: string, id: string, message: string): void {
  if (!file) return
  const line = `${stamp()} ${area}${id ? ` ${id}` : ''}: ${flatten(message).slice(0, MAX_MESSAGE_CHARS)}\n`
  queue = queue.then(() => write(line)).catch(() => undefined)
}

export function logError(action: string, id: string, message: string): void {
  console.error(`${action} ${id}: ${flatten(message)}`)
  logEvent(action, id, `error: ${message}`)
}

async function write(line: string): Promise<void> {
  const bytes = Buffer.byteLength(line)
  if (size + bytes > MAX_BYTES) {
    await rename(file, `${file}.1`).catch(() => undefined)
    size = 0
  }
  await appendFile(file, line, { mode: 0o600 })
  size += bytes
}

function flatten(message: string): string {
  return message.replace(/\s*\n\s*/g, ' | ').replace(/[\u0000-\u001f\u007f]/g, '')
}

function stamp(): string {
  const now = new Date()
  return `${now.toLocaleString('sv-SE')}.${String(now.getMilliseconds()).padStart(3, '0')}`
}
