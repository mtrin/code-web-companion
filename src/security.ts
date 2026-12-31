import { randomBytes } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export const TOKEN_HEADER = 'x-viewer-token'

export function createToken(): string {
  return randomBytes(24).toString('base64url')
}

export type Refused = 'host' | 'origin' | 'token'

// A refusal names its reason, so a page whose token is from before a restart can fetch the new one and try again.
export function localOnly(token: string, onRefused: (reason: Refused, method: string, path: string) => void = () => {}): MiddlewareHandler {
  return async (c, next) => {
    const refuse = (reason: Refused, error: string) => {
      onRefused(reason, c.req.method, c.req.path)
      return c.json({ error, refused: reason }, 403)
    }
    const host = c.req.header('host') ?? ''
    if (!LOCAL_HOSTS.has(hostname(host))) return refuse('host', 'forbidden host')
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header('origin')
      if (!origin || origin !== `http://${host}`) return refuse('origin', 'forbidden origin')
      if (c.req.header(TOKEN_HEADER) !== token) return refuse('token', 'This page is from before the companion restarted. Reload it.')
    }
    await next()
  }
}

function hostname(host: string): string {
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1)
  return host.split(':')[0] ?? ''
}
