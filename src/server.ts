import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { logEvent, openLog } from './log.ts'

const SHUTDOWN_GRACE_MS = 3000

await openLog(config.logFile).catch((error: unknown) => console.error(`log ${config.logFile}: ${error instanceof Error ? error.message : String(error)}`))
const { app, chats } = await createApp(config)

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  console.log(`code-web-companion listening on http://${info.address}:${info.port}, reading ${config.projectsDir}`)
  logEvent('server', '', `listening on ${info.address}:${info.port}`)
})

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    logEvent('server', '', `stopping on ${signal}`)
    chats.leaveAll()
    setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref()
  })
}
