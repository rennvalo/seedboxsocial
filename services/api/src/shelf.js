// The Station Shelf: the server keeps its own copy of shared videos and serves
// it as an always-on web seed, so a video keeps playing after its sharer
// closes the tab. Members never see any of this.
//
// Space rules (SHELF_MAX_GB):
//   - Below the cap nothing is dropped.
//   - To make room, first drop videos nobody is sharing right now, the one
//     shared longest ago first ("anything being shared counts as fresh").
//   - If every video is being shared, drop the ones with the most full copies
//     online, but only those with at least SHELF_SAFE_COPIES of them.
//   - If that still isn't enough, drop nothing and decline the new video.
//
// Bandwidth rules: the server sends at most SHELF_MAX_MBPS in total, at most
// SHELF_VIEWER_MAX_MBPS to any one request, and (optionally) at most
// SHELF_MONTHLY_GB per calendar month.

import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, statSync, statfsSync, unlinkSync, existsSync } from 'node:fs'
import { open, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { readPieces } from './tapeLabel.js'

const HEX40 = /^[a-f0-9]{40}$/
const MAX_CHUNK = 16 * 1024 * 1024 // Cloudflare's free plan refuses bodies over 100 MB
const SEND_CHUNK = 64 * 1024
const SHARED_WRITE_EVERY_MS = 60_000

export class ShelfError extends Error {
  constructor (status, message) { super(message); this.status = status }
}

const monthKey = t => new Date(t).toISOString().slice(0, 7)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function createShelf ({ db, config, now = () => Date.now(), log = console }) {
  const cfg = config.shelf
  const dir = cfg.dir
  const incoming = join(dir, '.incoming')
  const boxTtlMs = config.boxTtlSeconds * 1000
  if (cfg.enabled) {
    // A shelf problem must never take the whole API down: log it and carry on
    // with the shelf off (the site then works exactly as it did before).
    try { mkdirSync(incoming, { recursive: true }) } catch (err) {
      log.error?.(`[shelf] cannot write to ${dir} (${err.code}): shelf turned off`)
      cfg.enabled = false
    }
  }

  const finalPath = hash => join(dir, hash)
  const partPath = hash => join(incoming, `${hash}.part`)
  const safeUnlink = p => { try { unlinkSync(p) } catch {} }

  const q = {
    row: db.prepare('SELECT * FROM shelf WHERE reel_id = ?'),
    rowByHash: db.prepare(`SELECT s.*, r.duration_sec FROM shelf s JOIN reels r ON r.id = s.reel_id
                           WHERE s.info_hash = ? AND s.status = 'stored'`),
    reel: db.prepare('SELECT id, info_hash, tape_label, is_demo, jukebox_slot FROM reels WHERE id = ?'),
    used: db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'stored' THEN size_bytes END), 0) AS stored, COALESCE(SUM(CASE WHEN status = 'uploading' THEN size_bytes END), 0) AS reserved, SUM(status = 'stored') AS videos FROM shelf"),
    candidates: db.prepare(`SELECT s.reel_id, s.info_hash, s.size_bytes, s.last_shared_at,
                              COALESCE(l.boxes, 0) AS boxes, COALESCE(l.full, 0) AS full
                            FROM shelf s LEFT JOIN (
                              SELECT reel_id, COUNT(*) AS boxes, SUM(role = 'creator' OR complete = 1) AS full
                              FROM boxes WHERE spinning = 1 AND last_seen > ? GROUP BY reel_id
                            ) l ON l.reel_id = s.reel_id
                            WHERE s.status = 'stored' ORDER BY s.last_shared_at, s.rowid`),
    insert: db.prepare(`INSERT INTO shelf (reel_id, info_hash, size_bytes, status, verified_bytes, reserved_at, last_shared_at, last_upload_at)
                        VALUES (?, ?, ?, ?, 0, ?, ?, ?)`),
    deleteRow: db.prepare('DELETE FROM shelf WHERE reel_id = ?'),
    progress: db.prepare('UPDATE shelf SET verified_bytes = ?, last_upload_at = ? WHERE reel_id = ?'),
    stored: db.prepare("UPDATE shelf SET status = 'stored', stored_at = ?, last_shared_at = ? WHERE reel_id = ?"),
    drop: db.prepare("UPDATE shelf SET status = 'dropped', dropped_at = ?, drop_reason = ?, verified_bytes = 0 WHERE reel_id = ?"),
    decline: db.prepare("UPDATE shelf SET status = 'declined', drop_reason = ?, verified_bytes = 0 WHERE reel_id = ?"),
    shared: db.prepare("UPDATE shelf SET last_shared_at = ? WHERE reel_id = ? AND status IN ('stored', 'uploading')"),
    stalled: db.prepare("SELECT reel_id, info_hash FROM shelf WHERE status = 'uploading' AND COALESCE(last_upload_at, reserved_at) < ?"),
    allStored: db.prepare("SELECT reel_id, info_hash FROM shelf WHERE status = 'stored'"),
    uploadingHashes: db.prepare("SELECT info_hash FROM shelf WHERE status = 'uploading'"),
    monthUsed: db.prepare('SELECT bytes_sent FROM shelf_usage WHERE month = ?'),
    addUsage: db.prepare('INSERT INTO shelf_usage (month, bytes_sent) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET bytes_sent = bytes_sent + excluded.bytes_sent')
  }

  const tx = fn => {
    db.exec('BEGIN IMMEDIATE')
    try { const out = fn(); db.exec('COMMIT'); return out } catch (err) { db.exec('ROLLBACK'); throw err }
  }

  // Reels with a finished copy on the shelf, kept in memory for the listings.
  const onShelfSet = new Set(q.allStored.all().map(r => r.reel_id))
  const pieceCache = new Map()
  const busy = new Set() // reels with a chunk being written right now
  const lastSharedWrite = new Map()

  function piecesFor (reel) {
    let p = pieceCache.get(reel.id)
    if (!p && reel.tape_label) {
      p = readPieces(reel.tape_label)
      if (p) pieceCache.set(reel.id, p)
    }
    return p || null
  }

  function usage () {
    const u = q.used.get()
    return { stored: Number(u.stored), reserved: Number(u.reserved), videos: Number(u.videos || 0), cap: cfg.maxBytes }
  }

  /**
   * Work out which videos to drop so that `need` more bytes fit under the cap.
   * Pure planning: nothing changes. `exclude` is a reel that must stay.
   */
  function planRoom (need, { exclude = null } = {}) {
    const u = usage()
    let free = cfg.maxBytes - u.stored - u.reserved
    if (free >= need) return { fits: true, drops: [] }
    const all = q.candidates.all(now() - boxTtlMs)
      .filter(c => c.reel_id !== exclude)
      .map(c => ({ ...c, boxes: Number(c.boxes), full: Number(c.full) }))
    const quiet = all.filter(c => c.boxes === 0).sort((a, b) => a.last_shared_at - b.last_shared_at)
    const crowded = all.filter(c => c.boxes > 0 && c.full >= cfg.safeCopies)
      .sort((a, b) => b.full - a.full || a.last_shared_at - b.last_shared_at)
    const drops = []
    for (const [reason, list] of [['quiet', quiet], ['crowded', crowded]]) {
      for (const c of list) {
        if (free >= need) break
        drops.push({ ...c, reason })
        free += c.size_bytes
      }
    }
    return { fits: free >= need, drops }
  }

  function applyDrops (drops) {
    const t = now()
    for (const d of drops) {
      q.drop.run(t, d.reason, d.reel_id)
      onShelfSet.delete(d.reel_id)
    }
  }

  function removeFiles (hash) {
    safeUnlink(finalPath(hash))
    safeUnlink(partPath(hash))
  }

  /** The sharer's browser asks for room before uploading its copy. */
  function reserve (reelId) {
    if (!cfg.enabled) return { status: 'off' }
    const reel = q.reel.get(reelId)
    if (!reel) throw new ShelfError(404, 'Reel not found')
    const existing = q.row.get(reelId)
    if (existing?.status === 'stored' || existing?.status === 'uploading') return describe(existing)
    if (reel.is_demo || reel.jukebox_slot === 'simulated') return { status: 'declined', reason: 'demo' }
    const pieces = piecesFor(reel)
    if (!pieces) return { status: 'declined', reason: 'no-label' }
    if (pieces.multiFile) return { status: 'declined', reason: 'multi-file' }
    const size = pieces.length
    const t = now()

    const result = tx(() => {
      if (existing) q.deleteRow.run(reelId)
      const tooBig = size > cfg.maxVideoBytes || size > cfg.maxBytes
      const plan = tooBig ? { fits: false, drops: [] } : planRoom(size, { exclude: reelId })
      if (!plan.fits) {
        q.insert.run(reelId, reel.info_hash, size, 'declined', t, t, null)
        q.decline.run(tooBig ? 'too-big' : 'full', reelId)
        return { drops: [] }
      }
      applyDrops(plan.drops)
      q.insert.run(reelId, reel.info_hash, size, 'uploading', t, t, t)
      return { drops: plan.drops }
    })
    for (const d of result.drops) {
      removeFiles(d.info_hash)
      log.info?.(`[shelf] dropped ${d.info_hash.slice(0, 8)} (${d.reason}, ${d.size_bytes} bytes) to make room`)
    }
    return describe(q.row.get(reelId))
  }

  function describe (row) {
    if (!row) return { status: 'none' }
    const reel = q.reel.get(row.reel_id)
    const pieces = reel && piecesFor(reel)
    const pieceLength = pieces?.pieceLength || MAX_CHUNK
    return {
      status: row.status,
      sizeBytes: row.size_bytes,
      verifiedBytes: row.verified_bytes,
      chunkBytes: Math.max(pieceLength, Math.floor(MAX_CHUNK / pieceLength) * pieceLength),
      ...(row.drop_reason && row.status !== 'stored' ? { reason: row.drop_reason } : {})
    }
  }

  function status (reelId) { return describe(q.row.get(reelId)) }

  /** One chunk of the upload: whole pieces, in order, each checked against the tape label. */
  async function writePart (reelId, offset, buf) {
    const row = q.row.get(reelId)
    if (!row || row.status !== 'uploading') throw new ShelfError(409, 'No upload in progress for this reel.')
    const reel = q.reel.get(reelId)
    const pieces = piecesFor(reel)
    if (!pieces) throw new ShelfError(409, 'No piece index for this reel.')
    if (offset !== row.verified_bytes) throw new ShelfError(409, `Expected offset ${row.verified_bytes}`)
    const { pieceLength, length } = pieces
    const end = offset + buf.length
    if (!buf.length || end > length || (end !== length && buf.length % pieceLength !== 0)) {
      throw new ShelfError(400, 'Chunk must be whole pieces.')
    }
    for (let at = 0; at < buf.length; at += pieceLength) {
      const index = (offset + at) / pieceLength
      const piece = buf.subarray(at, Math.min(at + pieceLength, buf.length))
      const want = pieces.pieces.subarray(index * 20, index * 20 + 20)
      if (!createHash('sha1').update(piece).digest().equals(want)) {
        throw new ShelfError(422, `Piece ${index} does not match the reel.`)
      }
    }
    if (busy.has(reelId)) throw new ShelfError(409, 'Another chunk is being written.')
    busy.add(reelId)
    try {
      const fh = await open(partPath(row.info_hash), offset === 0 ? 'w' : 'r+')
      try { await fh.write(buf, 0, buf.length, offset) } finally { await fh.close() }
    } catch (err) {
      busy.delete(reelId)
      if (err.code === 'ENOSPC') {
        q.decline.run('disk-full', reelId)
        safeUnlink(partPath(row.info_hash))
        log.warn?.('[shelf] the disk is full before the shelf cap: lower SHELF_MAX_GB')
        throw new ShelfError(507, 'No room on the shelf.')
      }
      throw err
    }
    busy.delete(reelId)
    // The reel may have been removed while the chunk was written.
    const still = q.row.get(reelId)
    if (!still || still.status !== 'uploading') { safeUnlink(partPath(row.info_hash)); throw new ShelfError(409, 'Upload cancelled.') }
    const t = now()
    if (end === length) {
      await rename(partPath(row.info_hash), finalPath(row.info_hash))
      q.progress.run(end, t, reelId)
      q.stored.run(t, t, reelId)
      onShelfSet.add(reelId)
      log.info?.(`[shelf] stored ${row.info_hash.slice(0, 8)} (${length} bytes)`)
    } else {
      q.progress.run(end, t, reelId)
    }
    return describe(q.row.get(reelId))
  }

  /** Take a video off the shelf (sharer's choice, or the reel was removed). */
  function remove (reelId, reason = 'creator-removed') {
    const row = q.row.get(reelId)
    if (!row) return
    if (row.status === 'stored' || row.status === 'uploading') q.drop.run(now(), reason, reelId)
    onShelfSet.delete(reelId)
    removeFiles(row.info_hash)
  }

  /** A live box heartbeat: the video counts as freshly shared. */
  function noteShared (reelId) {
    const t = now()
    if (t - (lastSharedWrite.get(reelId) || 0) < SHARED_WRITE_EVERY_MS) return
    lastSharedWrite.set(reelId, t)
    q.shared.run(t, reelId)
  }

  /** Periodic tidy-up: stalled uploads, a lowered cap, stray files. */
  function sweep () {
    if (!cfg.enabled) return
    const t = now()
    for (const s of q.stalled.all(t - cfg.stallMinutes * 60_000)) {
      q.deleteRow.run(s.reel_id)
      safeUnlink(partPath(s.info_hash))
    }
    // Rows whose file has gone missing.
    for (const s of q.allStored.all()) {
      if (!existsSync(finalPath(s.info_hash))) { q.drop.run(t, 'missing', s.reel_id); onShelfSet.delete(s.reel_id) }
    }
    // Over the cap (it was lowered): drop in the usual order, as far as is safe.
    const plan = planRoom(0)
    if (plan.drops.length) {
      tx(() => applyDrops(plan.drops.map(d => ({ ...d, reason: 'cap-lowered' }))))
      for (const d of plan.drops) removeFiles(d.info_hash)
      log.info?.(`[shelf] dropped ${plan.drops.length} video(s) to get under the cap`)
    }
    if (!plan.fits) log.warn?.('[shelf] still over SHELF_MAX_GB: the remaining videos are being shared by too few people to drop')
    // Files with no row.
    const keep = new Set(q.allStored.all().map(r => r.info_hash))
    const keepParts = new Set(q.uploadingHashes.all().map(r => `${r.info_hash}.part`))
    for (const name of safeList(dir)) if (HEX40.test(name) && !keep.has(name)) safeUnlink(join(dir, name))
    for (const name of safeList(incoming)) if (!keepParts.has(name)) safeUnlink(join(incoming, name))
    flushUsage()
  }

  function safeList (d) { try { return readdirSync(d) } catch { return [] } }

  function checkDisk () {
    try {
      const s = statfsSync(dir)
      const free = s.bavail * s.bsize
      const u = usage()
      if (free < cfg.maxBytes - u.stored - u.reserved) {
        log.warn?.(`[shelf] SHELF_MAX_GB is ${(cfg.maxBytes / 1e9).toFixed(1)} GB but only ${(free / 1e9).toFixed(1)} GB is free on the disk`)
      }
    } catch {}
  }

  // ---------- bandwidth ----------
  let pending = 0
  let pendingMonth = monthKey(now())
  const active = new Set()

  function flushUsage () {
    if (!pending) return
    q.addUsage.run(pendingMonth, pending)
    pending = 0
  }
  function countSent (bytes) {
    const m = monthKey(now())
    if (m !== pendingMonth) { flushUsage(); pendingMonth = m }
    pending += bytes
  }
  function monthSent () {
    const m = monthKey(now())
    return Number(q.monthUsed.get(m)?.bytes_sent || 0) + (m === pendingMonth ? pending : 0)
  }
  const allowanceLeft = () => !cfg.monthlyBytes || monthSent() < cfg.monthlyBytes

  /** Is the shelf copy of this reel available to play right now? */
  function onShelf (reelId) {
    return cfg.enabled && onShelfSet.has(reelId) && allowanceLeft()
  }

  /**
   * Current per-request rate in bits per second (Infinity = no limit).
   * A viewer always gets at least 1.5x the video's own bitrate (floorBps), so
   * playback never stutters because of the per-viewer cap; the total cap
   * still applies.
   */
  function rateNow (floorBps = 0) {
    const total = cfg.maxMbps > 0 ? cfg.maxMbps * 1e6 : Infinity
    const each = cfg.viewerMaxMbps > 0 ? Math.max(cfg.viewerMaxMbps * 1e6, floorBps) : Infinity
    return Math.min(each, total / Math.max(1, active.size))
  }

  /** GET/HEAD /api/media/:hash with byte ranges, under the bandwidth caps. */
  async function serve (req, res, hash) {
    if (!cfg.enabled || !HEX40.test(hash)) throw new ShelfError(404, 'Not on the shelf.')
    const row = q.rowByHash.get(hash)
    if (!row) throw new ShelfError(404, 'Not on the shelf.')
    if (!allowanceLeft()) throw new ShelfError(503, 'The shelf is resting until next month.')
    let size
    try { size = statSync(finalPath(hash)).size } catch { throw new ShelfError(404, 'Not on the shelf.') }
    const floorBps = row.duration_sec > 0 ? 1.5 * (size * 8) / row.duration_sec : 0

    let start = 0
    let end = size - 1
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '')
    if (range) {
      if (range[1] === '') { start = Math.max(0, size - Number(range[2])); end = size - 1 } else {
        start = Number(range[1])
        end = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1)
      }
      if (start > end || start >= size) {
        res.status(416).set('content-range', `bytes */${size}`).end()
        return
      }
      res.status(206).set('content-range', `bytes ${start}-${end}/${size}`)
    }
    res.set({
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'content-length': String(end - start + 1),
      'cache-control': 'no-store'
    })
    if (req.method === 'HEAD') { res.end(); return }

    const fh = await open(finalPath(hash), 'r')
    const stream = {}
    active.add(stream)
    let closed = false
    res.on('close', () => { closed = true })
    try {
      let pos = start
      const buf = Buffer.allocUnsafe(SEND_CHUNK)
      // Pace before each write: a chunk may only leave once the time its bits
      // take at the current rate has passed (so even a single chunk is paced).
      let due = Date.now()
      while (pos <= end && !closed) {
        const want = Math.min(SEND_CHUNK, end - pos + 1)
        const rate = rateNow(floorBps)
        if (Number.isFinite(rate)) {
          due = Math.max(due, Date.now() - 1000) + (want * 8 / rate) * 1000
          const wait = due - Date.now()
          if (wait > 0) await sleep(wait)
          if (closed) break
        }
        const { bytesRead } = await fh.read(buf, 0, want, pos)
        if (!bytesRead) break
        const chunk = Buffer.from(buf.subarray(0, bytesRead))
        pos += bytesRead
        countSent(bytesRead)
        if (!res.write(chunk)) await new Promise(resolve => { res.once('drain', resolve); res.once('close', resolve) })
      }
    } finally {
      active.delete(stream)
      await fh.close().catch(() => {})
      if (!closed) res.end()
    }
  }

  // ---------- timers ----------
  let timers = []
  function start () {
    if (!cfg.enabled) return
    sweep()
    checkDisk()
    timers = [
      setInterval(sweep, cfg.sweepMinutes * 60_000),
      setInterval(flushUsage, 10_000)
    ]
    for (const t of timers) t.unref()
  }
  function stop () { for (const t of timers) clearInterval(t); flushUsage() }

  return {
    reserve, status, writePart, remove, noteShared, sweep, planRoom, usage, onShelf, serve, start, stop,
    flushUsage, monthSent, mediaUrl: hash => `/api/media/${hash}`, maxChunk: MAX_CHUNK
  }
}
