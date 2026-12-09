import { createHmac } from 'node:crypto'

/**
 * Time-limited TURN credentials (the "TURN REST API" scheme coturn implements
 * with `use-auth-secret` + `static-auth-secret`).
 *
 *   username   = "<unix-expiry>:<label>"
 *   credential = base64(HMAC-SHA1(secret, username))
 *
 * coturn recomputes the HMAC with the same shared secret and rejects the
 * credential once the expiry timestamp has passed, so leaked credentials die
 * on their own and the API never has to talk to coturn.
 */
export function makeTurnCredentials ({ secret, ttlSeconds, label = 'box', now = Date.now() }) {
  if (!secret) throw new Error('TURN secret is not configured')
  const expiry = Math.floor(now / 1000) + ttlSeconds
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'box'
  const username = `${expiry}:${safeLabel}`
  const credential = createHmac('sha1', secret).update(username).digest('base64')
  return { username, credential, expiresAt: expiry * 1000, ttlSeconds }
}

/** Build the iceServers array WebRTC / WebTorrent's rtcConfig expects. */
export function buildIceServers (config, label) {
  const iceServers = []
  if (config.stunUrls.length) iceServers.push({ urls: config.stunUrls })
  let turn = null
  if (config.turnUrls.length && config.turnSecret) {
    turn = makeTurnCredentials({ secret: config.turnSecret, ttlSeconds: config.turnTtlSeconds, label })
    iceServers.push({ urls: config.turnUrls, username: turn.username, credential: turn.credential })
  }
  return { iceServers, turn }
}
