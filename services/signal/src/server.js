import { Server } from 'bittorrent-tracker'
import { pathToFileURL } from 'node:url'

/**
 * SeedBoxSocial signal service.
 *
 * Browsers open one WebSocket here and exchange WebRTC offers/answers so their
 * decks can find each other. No video passes through this service: once two
 * boxes are introduced, chunks flow over a direct WebRTC data channel (Tier 1)
 * or through the TLS TURN relay on 443 (Tier 2).
 *
 * Only the WebSocket transport is enabled: no UDP / HTTP announce endpoints,
 * no public stats page. In production Caddy terminates TLS for
 * wss://signal.<domain> on 443 and proxies here.
 */

const env = process.env
const PORT = Number(env.PORT || 4100)
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
const ANNOUNCE_INTERVAL_MS = Number(env.ANNOUNCE_INTERVAL_MS || 60_000)
const PING_INTERVAL_MS = Number(env.PING_INTERVAL_MS || 30_000)
const MAX_SWARMS =Number(env.MAX_SWARMS || 50_000)

export function createSignalServer ({ allowedOrigins = ALLOWED_ORIGINS, interval = ANNOUNCE_INTERVAL_MS, pingInterval = PING_INTERVAL_MS } = {}) {
  const server = new Server({
    udp: false,
    http: false,
    stats: false,
    trustProxy: true,
    interval,
    ws: {
      maxPayload: 256 * 1024,
      // Only let our own web app open signaling sockets (when configured).
      verifyClient: allowedOrigins.length
        ? (info) => allowedOrigins.includes(info.origin)
        : undefined
    },
    filter (infoHash, params, cb) {
      if (Object.keys(server.torrents).length > MAX_SWARMS && !server.torrents[infoHash]) {
        return cb(new Error('Signal is busy, please retry'))
      }
      cb(null)
    }
  })

  // Our own tiny HTTP handlers. Registered synchronously so they run before the
  // library's default 404 handler (which it adds on the next tick).
  server.http.on('request', (req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      const swarms = Object.values(server.torrents)
      let decks = 0
      for (const s of swarms) decks += s.peers?.length || 0
      res.setHeader('content-type', 'application/json')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({ ok: true, service: 'seedboxsocial-signal', reels: swarms.length, activeDecks: decks }))
    }
  })

  // Keepalive. Proxies (Cloudflare closes WebSockets idle for 100s) and
  // browsers (background tabs throttle timers, so announces can come late)
  // both let quiet sockets die. A server-side ping every 30s keeps a creator's
  // background tab reachable, and sockets that miss a pong are dropped, so
  // viewers are not handed offers for decks that are gone.
  // (The library turns off the ws client list, so track sockets here.)
  const sockets = new Set()
  const pingTimer = setInterval(() => {
    for (const socket of sockets) {
      if (socket.sbsAlive === false) { sockets.delete(socket); socket.terminate(); continue }
      socket.sbsAlive = false
      try { socket.ping() } catch {}
    }
  }, pingInterval)
  pingTimer.unref()
  server.ws?.on('connection', socket => {
    socket.sbsAlive = true
    sockets.add(socket)
    socket.on('pong', () => { socket.sbsAlive = true })
    socket.on('close', () => sockets.delete(socket))
  })
  server.openSockets = () => sockets.size
  const close = server.close.bind(server)
  server.close = cb => { clearInterval(pingTimer); return close(cb) }

  server.on('error', err => console.error('[signal] error:', err.message))
  server.on('warning', err => console.warn('[signal] warning:', err.message))
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createSignalServer()
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[signal] listening on :${PORT} (ws only)${ALLOWED_ORIGINS.length ? ' origins=' + ALLOWED_ORIGINS.join(',') : ''}`)
  })
  const shutdown = () => server.close(() => process.exit(0))
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
