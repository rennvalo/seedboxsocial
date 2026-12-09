import { loadConfig } from './config.js'
import { openDb } from './db.js'
import { createApp } from './app.js'
import { seedDemo } from './seed.js'

const config = loadConfig()
const db = openDb(config.dbPath)
if (config.seedDemo && seedDemo(db, config)) console.log('[api] seeded demo listings')
if (!config.turnSecret || !config.turnUrls.length) {
  console.warn('[api] TURN relay not configured (TURN_SECRET / TURN_URLS). Cafe-tier fallback disabled; STUN + Jukebox still work.')
}

const app = createApp({ db, config })
const server = app.listen(config.port, () => {
  console.log(`[api] on air at :${config.port}  signal=${config.publicSignalUrl}`)
})

const shutdown = () => {
  server.close(() => { db.close(); process.exit(0) })
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
