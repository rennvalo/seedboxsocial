import express from 'express'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { tx } from './db.js'
import { buildIceServers, makeTurnCredentials } from './turn.js'
import { badgeFor, shareRatio, BADGES } from './badges.js'
import { buildMagnet, isAllowedWebSeed, isInfoHash, parseMagnet } from './magnet.js'
import { tapeLabelInfoHash } from './tapeLabel.js'
import { createShelf } from './shelf.js'

export const FORMAT_TAGS = ['VHS Rip', 'MiniDV', 'Camcorder', 'Home Movie']
export const ROUTES = ['home-p2p', 'cafe-relay', 'jukebox-https', 'unknown']
const JUKEBOX = ['none', 'mirror', 'simulated']
const CLIENT_ID = /^[a-zA-Z0-9_-]{8,64}$/
const HANDLE = /^[a-zA-Z0-9_]{3,24}$/
const MAX_DELTA_BYTES = 4 * 1024 ** 3 // cap per heartbeat so a bad client cannot mint ratio

const sha256 = s => createHash('sha256').update(s).digest('hex')
const now = () => Date.now()

class HttpError extends Error {
  constructor (status, message) { super(message); this.status = status }
}
const bad = msg => new HttpError(400, msg)

/** Tiny fixed-window rate limiter (per key). Good enough for one API node. */
function rateLimiter ({ windowMs, max }) {
  const hits = new Map()
  setInterval(() => {
    const cutoff = now() - windowMs
    for (const [k, v] of hits) if (v.start < cutoff) hits.delete(k)
  }, windowMs).unref()
  return (key) => {
    const t = now()
    const h = hits.get(key)
    if (!h || t - h.start > windowMs) { hits.set(key, { start: t, n: 1 }); return true }
    h.n++
    return h.n <= max
  }
}

function slugify (title, infoHash) {
  const base = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  return `${base || 'reel'}-${infoHash.slice(0, 6)}`
}

function str (v, { name, min = 0, max = 200, optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null
    if (min > 0) throw bad(`${name} is required`)
    return ''
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`)
  const s = v.trim()
  if (s.length < min || s.length > max) throw bad(`${name} must be ${min}-${max} characters`)
  return s
}

export function createApp ({ db, config, shelf = createShelf({ db, config }) }) {
  const app = express()
  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', true)
  app.use(express.json({ limit: '4mb' }))

  const limitWrites = rateLimiter({ windowMs: 60_000, max: 1200 })
  // Generous: many people can share one public IP (a cafe, a campus, a home
  // router), and every page load asks for connection settings once or twice.
  const limitProbe = rateLimiter({ windowMs: 60_000, max: 600 })

  // ---------- statements ----------
  const q = {
    memberByToken: db.prepare('SELECT * FROM members WHERE token_hash = ?'),
    memberByHandle: db.prepare('SELECT * FROM members WHERE handle = ?'),
    memberById: db.prepare('SELECT * FROM members WHERE id = ?'),
    insertMember: db.prepare('INSERT INTO members (id, handle, display_name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)'),
    addBytes: db.prepare('UPDATE members SET bytes_up = bytes_up + ?, bytes_down = bytes_down + ? WHERE id = ?'),
    reelBySlug: db.prepare(`SELECT r.*, m.handle AS creator_handle, m.display_name AS creator_name, m.bytes_up AS c_up, m.bytes_down AS c_down
                            FROM reels r JOIN members m ON m.id = r.creator_id WHERE r.slug = ? OR r.id = ?`),
    reelByHash: db.prepare('SELECT id, slug FROM reels WHERE info_hash = ?'),
    reels: db.prepare(`SELECT r.*, m.handle AS creator_handle, m.display_name AS creator_name, m.bytes_up AS c_up, m.bytes_down AS c_down
                       FROM reels r JOIN members m ON m.id = r.creator_id ORDER BY r.created_at DESC LIMIT ? OFFSET ?`),
    reelsByCreator: db.prepare(`SELECT r.*, m.handle AS creator_handle, m.display_name AS creator_name, m.bytes_up AS c_up, m.bytes_down AS c_down
                                FROM reels r JOIN members m ON m.id = r.creator_id WHERE r.creator_id = ? ORDER BY r.created_at DESC`),
    insertReel: db.prepare(`INSERT INTO reels (id, slug, title, description, info_hash, magnet_uri, tape_label, file_name, size_bytes,
                            duration_sec, format_tag, thumb_data, web_seed_url, jukebox_slot, creator_id, is_demo, created_at, allow_save)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    deleteReel: db.prepare('DELETE FROM reels WHERE id = ?'),
    setTapeLabel: db.prepare('UPDATE reels SET tape_label = ? WHERE id = ? AND tape_label IS NULL'),
    tapeLabel: db.prepare('SELECT tape_label FROM reels WHERE slug = ? OR id = ?'),
    liveBoxes: db.prepare(`SELECT reel_id, COUNT(*) AS boxes, SUM(role = 'creator') AS creators,
                             SUM(route = 'home-p2p') AS home, SUM(route = 'cafe-relay') AS relay, SUM(route = 'jukebox-https') AS jukebox
                           FROM boxes WHERE spinning = 1 AND last_seen > ? GROUP BY reel_id`),
    liveBoxesFor: db.prepare(`SELECT COUNT(*) AS boxes, SUM(role = 'creator') AS creators,
                             SUM(route = 'home-p2p') AS home, SUM(route = 'cafe-relay') AS relay, SUM(route = 'jukebox-https') AS jukebox
                           FROM boxes WHERE reel_id = ? AND spinning = 1 AND last_seen > ?`),
    watchersFor: db.prepare('SELECT COUNT(*) AS n FROM boxes WHERE reel_id = ? AND last_seen > ?'),
    box: db.prepare('SELECT * FROM boxes WHERE reel_id = ? AND client_id = ?'),
    upsertBox: db.prepare(`INSERT INTO boxes (reel_id, client_id, member_id, role, route, spinning, up_bytes, down_bytes, first_seen, last_seen, complete)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                           ON CONFLICT (reel_id, client_id) DO UPDATE SET member_id = excluded.member_id, role = excluded.role,
                             route = excluded.route, spinning = excluded.spinning, complete = excluded.complete, up_bytes = excluded.up_bytes,
                             down_bytes = excluded.down_bytes, last_seen = excluded.last_seen`),
    signOff: db.prepare('DELETE FROM boxes WHERE reel_id = ? AND client_id = ?'),
    pruneBoxes: db.prepare('DELETE FROM boxes WHERE last_seen < ?'),
    recentSpinReq: db.prepare('SELECT id FROM spin_requests WHERE reel_id = ? AND from_client = ? AND created_at > ?'),
    insertSpinReq: db.prepare('INSERT INTO spin_requests (reel_id, from_member, from_client, created_at) VALUES (?, ?, ?, ?)'),
    pendingSpinReqs: db.prepare(`SELECT r.id AS reel_id, r.slug, r.title, COUNT(s.id) AS requests, MAX(s.created_at) AS latest
                                 FROM spin_requests s JOIN reels r ON r.id = s.reel_id
                                 WHERE r.creator_id = ? AND s.seen = 0 GROUP BY r.id ORDER BY latest DESC`),
    ackSpinReqs: db.prepare('UPDATE spin_requests SET seen = 1 WHERE reel_id IN (SELECT id FROM reels WHERE creator_id = ?)'),
    ackSpinReqsReel: db.prepare('UPDATE spin_requests SET seen = 1 WHERE reel_id = ? AND reel_id IN (SELECT id FROM reels WHERE creator_id = ?)')
  }

  const boxCutoff = () => now() - config.boxTtlSeconds * 1000
  setInterval(() => q.pruneBoxes.run(now() - 24 * 3600 * 1000), 10 * 60 * 1000).unref()

  // ---------- serializers ----------
  const serializeMember = (m, { self = false } = {}) => {
    const badge = badgeFor(m.bytes_up, m.bytes_down)
    const ratio = shareRatio(m.bytes_up, m.bytes_down)
    return {
      id: m.id,
      handle: m.handle,
      displayName: m.display_name,
      bytesUp: m.bytes_up,
      bytesDown: m.bytes_down,
      shareRatio: Number.isFinite(ratio) ? Math.round(ratio * 100) / 100 : null,
      badge,
      memberSince: m.created_at,
      ...(self ? { self: true } : {})
    }
  }

  const serializeReel = (r, live) => {
    const boxes = Number(live?.boxes || 0)
    // A copy on the Station Shelf plays like an always-on mirror. The web app
    // already treats 'mirror' as always on air, so nothing on screen changes.
    const onShelf = shelf.onShelf(r.id)
    const jukeboxSlot = onShelf && r.jukebox_slot === 'none' ? 'mirror' : r.jukebox_slot
    return {
      id: r.id,
      slug: r.slug,
      title: r.title,
      description: r.description,
      infoHash: r.info_hash,
      magnetUri: r.magnet_uri,
      hasTapeLabel: r.tape_label != null,
      fileName: r.file_name,
      sizeBytes: r.size_bytes,
      durationSec: r.duration_sec,
      formatTag: r.format_tag,
      thumb: r.thumb_data,
      webSeedUrl: r.web_seed_url,
      jukeboxSlot,
      shelfUrl: onShelf ? shelf.mediaUrl(r.info_hash) : null,
      allowSave: r.allow_save !== 0,
      isDemo: !!r.is_demo,
      createdAt: r.created_at,
      creator: {
        id: r.creator_id,
        handle: r.creator_handle,
        displayName: r.creator_name,
        badge: badgeFor(r.c_up || 0, r.c_down || 0)
      },
      signal: {
        liveBoxes: boxes,
        creatorOnline: Number(live?.creators || 0) > 0,
        routes: { homeP2P: Number(live?.home || 0), cafeRelay: Number(live?.relay || 0), jukeboxHttps: Number(live?.jukebox || 0) },
        jukeboxOnAir: jukeboxSlot !== 'none',
        offAir: boxes === 0 && jukeboxSlot === 'none'
      }
    }
  }

  // ---------- auth ----------
  const memberFrom = req => {
    const h = req.get('authorization') || ''
    const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(h)
    if (!m) return null
    return q.memberByToken.get(sha256(m[1])) || null
  }
  const requireMember = (req) => {
    const m = memberFrom(req)
    if (!m) throw new HttpError(401, 'Get a member card first (sign in).')
    return m
  }
  const guard = limiter => (req, res, next) => {
    if (!limiter(req.ip)) return res.status(429).json({ error: 'Too much static on the line. Try again in a minute.' })
    next()
  }

  // ---------- routes ----------
  app.get('/api/health', (req, res) => {
    db.prepare('SELECT 1').get()
    res.json({ ok: true, service: 'seedboxsocial-api', time: now() })
  })

  /**
   * Network self-test config. The browser uses this to probe STUN, TURN on 443
   * and the WSS signal server, then decides which tier it is on.
   */
  app.get('/api/network-check', guard(limitProbe), (req, res) => {
    const member = memberFrom(req)
    const { iceServers, turn } = buildIceServers(config, member?.handle || 'guest')
    const turnUrls = config.turnUrls
    res.set('cache-control', 'no-store').json({
      signalUrl: config.publicSignalUrl,
      iceServers,
      turnConfigured: !!turn,
      turnExpiresAt: turn?.expiresAt || null,
      probes: {
        stun: config.stunUrls,
        // The cafe-Wi-Fi lifeline: TURN over TLS on TCP 443.
        turn443: turnUrls.filter(u => /^turns:/.test(u) || /:443(\?|$)/.test(u)),
        turnOther: turnUrls.filter(u => !(/^turns:/.test(u) || /:443(\?|$)/.test(u))),
        signal: config.publicSignalUrl
      },
      serverTime: now()
    })
  })

  app.get('/api/turn-credentials', guard(limitProbe), (req, res) => {
    if (!config.turnSecret || !config.turnUrls.length) return res.status(503).json({ error: 'Relay not configured' })
    const member = memberFrom(req)
    const cred = makeTurnCredentials({ secret: config.turnSecret, ttlSeconds: config.turnTtlSeconds, label: member?.handle || 'guest' })
    res.set('cache-control', 'no-store').json({ urls: config.turnUrls, ...cred })
  })

  app.get('/api/badges', (req, res) => res.json({ badges: BADGES }))

  // Members ("member cards"). Lightweight: a handle plus a bearer token kept in localStorage.
  app.post('/api/members', guard(limitWrites), (req, res) => {
    const handle = str(req.body?.handle, { name: 'Handle', min: 3, max: 24 })
    if (!HANDLE.test(handle)) throw bad('Handle can use letters, numbers and underscores (3-24).')
    const displayName = str(req.body?.displayName, { name: 'Display name', max: 48, optional: true }) || handle
    if (q.memberByHandle.get(handle)) throw new HttpError(409, 'That handle is already on the dial.')
    const id = randomUUID()
    const token = randomBytes(32).toString('base64url')
    q.insertMember.run(id, handle, displayName, sha256(token), now())
    res.status(201).json({ member: serializeMember(q.memberById.get(id), { self: true }), token })
  })

  app.get('/api/me', (req, res) => {
    const m = requireMember(req)
    res.json({ member: serializeMember(m, { self: true }), spinRequests: q.pendingSpinReqs.all(m.id).map(r => ({ ...r, requests: Number(r.requests) })) })
  })

  app.post('/api/me/spin-requests/ack', (req, res) => {
    const m = requireMember(req)
    if (req.body?.reelId) q.ackSpinReqsReel.run(String(req.body.reelId), m.id)
    else q.ackSpinReqs.run(m.id)
    res.json({ ok: true })
  })

  app.get('/api/members/:handle', (req, res) => {
    const m = q.memberByHandle.get(req.params.handle)
    if (!m) throw new HttpError(404, 'No member by that handle. Check the listings.')
    const viewer = memberFrom(req)
    const liveMap = new Map(q.liveBoxes.all(boxCutoff()).map(l => [l.reel_id, l]))
    res.json({
      member: serializeMember(m, { self: viewer?.id === m.id }),
      reels: q.reelsByCreator.all(m.id).map(r => serializeReel(r, liveMap.get(r.id)))
    })
  })

  // Reels
  app.get('/api/reels', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200)
    const offset = Math.max(Number(req.query.offset) || 0, 0)
    const liveMap = new Map(q.liveBoxes.all(boxCutoff()).map(l => [l.reel_id, l]))
    res.json({ reels: q.reels.all(limit, offset).map(r => serializeReel(r, liveMap.get(r.id))), boxTtlSeconds: config.boxTtlSeconds })
  })

  app.get('/api/reels/:slug', (req, res) => {
    const r = q.reelBySlug.get(req.params.slug, req.params.slug)
    if (!r) throw new HttpError(404, 'That reel is not in the listings.')
    const cutoff = boxCutoff()
    const out = serializeReel(r, q.liveBoxesFor.get(r.id, cutoff))
    out.signal.watchers = Number(q.watchersFor.get(r.id, cutoff).n)
    res.json({ reel: out })
  })

  // The piece index ("tape label"): lets viewers start without waiting for a peer to send metadata.
  app.get('/api/reels/:slug/tape-label', (req, res) => {
    const row = q.tapeLabel.get(req.params.slug, req.params.slug)
    if (!row?.tape_label) throw new HttpError(404, 'No tape label on file for this reel.')
    res.set('content-type', 'application/octet-stream')
    res.set('cache-control', 'public, max-age=31536000, immutable')
    res.send(Buffer.from(row.tape_label))
  })

  app.post('/api/reels', guard(limitWrites), (req, res) => {
    const m = requireMember(req)
    const b = req.body || {}
    const title = str(b.title, { name: 'Title', min: 2, max: 90 })
    const description = str(b.description, { name: 'Description', max: 600 }) || ''
    if (!FORMAT_TAGS.includes(b.formatTag)) throw bad(`Format tag must be one of: ${FORMAT_TAGS.join(', ')}`)
    const parsed = parseMagnet(b.magnetUri)
    if (!parsed) throw bad('Reel link is not a valid magnet link.')
    let tapeLabel = null
    if (b.tapeLabel) {
      if (typeof b.tapeLabel !== 'string') throw bad('Tape label must be base64')
      tapeLabel = Buffer.from(b.tapeLabel, 'base64')
      if (tapeLabel.length > config.maxTapeLabelBytes) throw bad('Tape label is too large')
      if (tapeLabelInfoHash(tapeLabel) !== parsed.infoHash) throw bad('Tape label does not match the reel link.')
    }

    // The exact same video is already listed (maybe stuck offline, maybe its
    // sharer is gone for good): this member becomes another source for it
    // instead of creating a duplicate. Their browser shares it from now on,
    // and the Station Shelf can take its copy from them.
    const dup = q.reelByHash.get(parsed.infoHash)
    if (dup) {
      if (tapeLabel) q.setTapeLabel.run(tapeLabel, dup.id)
      const r = q.reelBySlug.get(dup.id, dup.id)
      return res.status(200).json({ reel: serializeReel(r, q.liveBoxesFor.get(r.id, boxCutoff())), joined: true })
    }

    const jukeboxSlot = JUKEBOX.includes(b.jukeboxSlot) ? b.jukeboxSlot : 'none'
    let webSeedUrl = null
    if (b.webSeedUrl) {
      if (!isAllowedWebSeed(b.webSeedUrl, config.allowInsecureWebSeeds)) throw bad('Jukebox mirror must be an https:// URL.')
      webSeedUrl = b.webSeedUrl
    }
    if (jukeboxSlot === 'mirror' && !webSeedUrl) throw bad('A mirror Jukebox slot needs an HTTPS URL.')

    const thumb = typeof b.thumbData === 'string' && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(b.thumbData) && b.thumbData.length < 250_000
      ? b.thumbData
      : null
    const sizeBytes = Number.isFinite(Number(b.sizeBytes)) && Number(b.sizeBytes) > 0 ? Math.floor(Number(b.sizeBytes)) : null
    const durationSec = Number.isFinite(Number(b.durationSec)) && Number(b.durationSec) > 0 ? Number(b.durationSec) : null
    const fileName = str(b.fileName, { name: 'File name', max: 200, optional: true })

    const magnetUri = buildMagnet({
      infoHash: parsed.infoHash,
      name: parsed.name || fileName || title,
      announce: [config.publicSignalUrl, ...parsed.announce.filter(u => /^wss?:\/\//.test(u))],
      webSeeds: [...parsed.webSeeds.filter(u => isAllowedWebSeed(u, config.allowInsecureWebSeeds)), ...(webSeedUrl ? [webSeedUrl] : [])]
    })

    const id = randomUUID()
    let slug = slugify(title, parsed.infoHash)
    if (q.reelBySlug.get(slug, slug)) slug = `${slug}-${randomBytes(2).toString('hex')}`
    q.insertReel.run(id, slug, title, description, parsed.infoHash, magnetUri, tapeLabel, fileName, sizeBytes, durationSec,
      b.formatTag, thumb, webSeedUrl, jukeboxSlot, m.id, 0, now(), b.allowSave === false ? 0 : 1)
    const r = q.reelBySlug.get(id, id)
    res.status(201).json({ reel: serializeReel(r, null) })
  })

  app.delete('/api/reels/:id', (req, res) => {
    const m = requireMember(req)
    const r = q.reelBySlug.get(req.params.id, req.params.id)
    if (!r) throw new HttpError(404, 'Reel not found')
    if (r.creator_id !== m.id) throw new HttpError(403, 'Only the creator can pull this reel off the air.')
    shelf.remove(r.id)
    q.deleteReel.run(r.id)
    res.json({ ok: true })
  })

  // "Ping Creator to Spin Up"
  app.post('/api/reels/:id/spin-requests', guard(limitWrites), (req, res) => {
    const r = q.reelBySlug.get(req.params.id, req.params.id)
    if (!r) throw new HttpError(404, 'Reel not found')
    const clientId = String(req.body?.clientId || '')
    if (!CLIENT_ID.test(clientId)) throw bad('clientId missing')
    const member = memberFrom(req)
    if (q.recentSpinReq.get(r.id, clientId, now() - 10 * 60 * 1000)) {
      return res.json({ ok: true, duplicate: true, message: 'Already rang the creator. Their phone is ringing off the hook.' })
    }
    q.insertSpinReq.run(r.id, member?.id || null, clientId, now())
    res.status(201).json({ ok: true, message: `Pinged @${r.creator_handle}. We'll leave the porch light on.` })
  })

  // Live box heartbeats: every open deck (viewer or creator) reports in.
  app.post('/api/boxes/heartbeat', guard(limitWrites), (req, res) => {
    const b = req.body || {}
    const clientId = String(b.clientId || '')
    if (!CLIENT_ID.test(clientId)) throw bad('clientId missing')
    const r = q.reelBySlug.get(String(b.reelId || ''), String(b.reelId || ''))
    if (!r) throw new HttpError(404, 'Reel not found')
    const member = memberFrom(req)
    const role = b.role === 'creator' && member?.id === r.creator_id ? 'creator' : 'viewer'
    const route = ROUTES.includes(b.route) ? b.route : 'unknown'
    const spinning = b.spinning === false ? 0 : 1
    const complete = role === 'creator' || b.complete === true ? 1 : 0
    const up = Math.max(0, Math.floor(Number(b.upBytes) || 0))
    const down = Math.max(0, Math.floor(Number(b.downBytes) || 0))
    const t = now()

    tx(db, () => {
      const prev = q.box.get(r.id, clientId)
      // Counters are cumulative per session; a drop means the tab restarted.
      const dUp = Math.min(MAX_DELTA_BYTES, prev && up >= prev.up_bytes ? up - prev.up_bytes : up)
      const dDown = Math.min(MAX_DELTA_BYTES, prev && down >= prev.down_bytes ? down - prev.down_bytes : down)
      q.upsertBox.run(r.id, clientId, member?.id || null, role, route, spinning, up, down, prev?.first_seen || t, t, complete)
      if (member && (dUp || dDown)) q.addBytes.run(dUp, dDown, member.id)
    })

    if (spinning) shelf.noteShared(r.id)

    const live = q.liveBoxesFor.get(r.id, boxCutoff())
    res.json({ ok: true, nextHeartbeatMs: 15_000, signal: serializeReel(r, live).signal })
  })

  app.post('/api/boxes/sign-off', (req, res) => {
    const clientId = String(req.body?.clientId || '')
    const reelId = String(req.body?.reelId || '')
    if (CLIENT_ID.test(clientId) && reelId) {
      const r = q.reelBySlug.get(reelId, reelId)
      if (r) q.signOff.run(r.id, clientId)
    }
    res.status(204).end()
  })

  // ---------- Station Shelf (server copies; invisible to members) ----------
  const creatorReel = req => {
    const m = requireMember(req)
    const r = q.reelBySlug.get(req.params.id, req.params.id)
    if (!r) throw new HttpError(404, 'Reel not found')
    if (r.creator_id !== m.id) throw new HttpError(403, 'Only the creator can do that.')
    return r
  }
  // Any member may hand the server its copy: every piece is checked against the
  // reel's tape label, so only the identical video can ever get onto the shelf.
  // (This is how a video whose sharer is gone gets back on the shelf.)
  const memberReel = req => {
    requireMember(req)
    const r = q.reelBySlug.get(req.params.id, req.params.id)
    if (!r) throw new HttpError(404, 'Reel not found')
    return r
  }

  app.get('/api/shelf', (req, res) => {
    const u = shelf.usage()
    res.set('cache-control', 'no-store').json({ ...u, sentThisMonth: shelf.monthSent() })
  })

  app.post('/api/reels/:id/shelf', guard(limitWrites), (req, res) => {
    const r = memberReel(req)
    res.json(shelf.reserve(r.id))
  })

  app.get('/api/reels/:id/shelf', (req, res) => {
    const r = memberReel(req)
    res.set('cache-control', 'no-store').json(shelf.status(r.id))
  })

  app.put('/api/reels/:id/shelf/part', express.raw({ type: () => true, limit: '64mb' }), async (req, res) => {
    const r = memberReel(req)
    const offset = Number(req.query.offset)
    if (!Number.isInteger(offset) || offset < 0) throw bad('offset missing')
    if (!Buffer.isBuffer(req.body)) throw bad('Send the chunk as raw bytes.')
    res.json(await shelf.writePart(r.id, offset, req.body))
  })

  app.delete('/api/reels/:id/shelf', (req, res) => {
    const r = creatorReel(req)
    shelf.remove(r.id)
    res.json({ ok: true })
  })

  // The shelf copy itself: a plain HTTPS web seed with byte ranges.
  app.get('/api/media/:hash', (req, res) => shelf.serve(req, res, String(req.params.hash).toLowerCase()))

  app.use('/api', (req, res) => res.status(404).json({ error: 'No such channel.' }))

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500)
    if (status >= 500) console.error(err)
    res.status(status).json({ error: status >= 500 ? 'Technical difficulties. Please stand by.' : err.message })
  })

  return app
}
