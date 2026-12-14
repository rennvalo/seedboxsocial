// The SeedBox engine: one P2P client per tab, a registry of loaded reels
// ("boxes"), live route detection, and heartbeats to the metadata API.
//
// Connection waterfall (all automatic, no user action):
//   Tier 1  direct WebRTC data channels between decks (STUN only)
//   Tier 2  WebRTC through the TLS TURN relay on TCP 443 (rtcConfig.iceServers)
//   Tier 3  HTTPS web seed (ws= / url-list) — the 24/7 Jukebox Slot
// Browser builds speak WebRTC + HTTPS only: no desktop-style TCP/UDP ports.

import './polyfills.js' // must run before the engine loads (older iPhones)
import MemoryChunkStore from 'memory-chunk-store'
import { Api } from './api.js'
import { keepOnShelf } from './shelf.js'
import { isStaleBuildError, reloadForUpdate } from './update.js'

// Where downloaded pieces are kept. The engine's default writes them to the
// browser's private file storage, which fails on older Safari (iOS 17): the
// first piece arrives and then nothing more is saved, so the video never
// starts. Those browsers keep pieces in memory instead.
const storeOpts = () => (globalThis.__sbsNativeFileWrite ? {} : { store: MemoryChunkStore, storeCacheSlots: 0 })

/**
 * A read-only piece store backed by the video file itself, for sharing your
 * own video. Pieces are read from the file on demand instead of being copied
 * into memory or browser storage. That copy is what crashed iPhones (iOS 17
 * Safari holds it all in memory): "A problem repeatedly occurred".
 */
function fileStore (file) {
  return class FileChunkStore {
    constructor (chunkLength) {
      this.chunkLength = Number(chunkLength)
      this.length = file.size
      this.closed = false
    }

    put (index, buf, cb = () => {}) { queueMicrotask(() => cb(null)) } // the file already has it

    get (index, opts, cb) {
      if (typeof opts === 'function') { cb = opts; opts = null }
      if (this.closed) return queueMicrotask(() => cb(new Error('Storage is closed')))
      const pieceStart = index * this.chunkLength
      const pieceLen = Math.min(this.chunkLength, file.size - pieceStart)
      const offset = opts?.offset || 0
      const len = opts?.length ?? (pieceLen - offset)
      if (pieceLen <= 0 || offset + len > pieceLen) return queueMicrotask(() => cb(new Error('Out of range')))
      file.slice(pieceStart + offset, pieceStart + offset + len).arrayBuffer()
        .then(b => cb(null, new Uint8Array(b)), err => cb(err))
    }

    close (cb = () => {}) { this.closed = true; queueMicrotask(() => cb(null)) }
    destroy (cb = () => {}) { this.closed = true; queueMicrotask(() => cb(null)) }
  }
}

const VIDEO_EXT = /\.(mp4|m4v|webm|mov)$/i
const HEARTBEAT_MS = 15_000
const MAX_WATCHED_SHARED = 3

let clientPromise = null
let iceCache = null // { iceServers, signalUrl, expiresAt }
let workerPromise = null
let serverReady = false
const boxes = new Map() // reelId -> box
const listeners = new Set()

const emit = () => { for (const fn of listeners) { try { fn(listBoxes()) } catch {} } }
export function subscribeBoxes (fn) { listeners.add(fn); fn(listBoxes()); return () => listeners.delete(fn) }
export function listBoxes () { return [...boxes.values()] }
export function getBox (reelId) { return boxes.get(reelId) || null }

export async function getIceConfig (force = false) {
  if (!force && iceCache && iceCache.expiresAt - Date.now() > 10 * 60 * 1000) return iceCache
  // Retry instead of giving up: a busy shared network (a cafe, or one home
  // router for everyone) can briefly hit the rate limit, and without this the
  // player sat on "Connecting…" forever.
  let cfg
  for (let attempt = 0; ; attempt++) {
    try { cfg = await Api.networkCheck(); break } catch (err) {
      if (iceCache) return iceCache
      if (attempt >= 5) throw err
      await new Promise(r => setTimeout(r, Math.min(1000 * 2 ** attempt, 15000)))
    }
  }
  iceCache = {
    iceServers: cfg.iceServers,
    signalUrl: cfg.signalUrl,
    expiresAt: cfg.turnExpiresAt || Date.now() + 6 * 3600 * 1000
  }
  return iceCache
}

/** Register the stream worker so <video> can play chunks as they arrive. */
function registerWorker () {
  if (workerPromise) return workerPromise
  workerPromise = (async () => {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return null
    try {
      const reg = await navigator.serviceWorker.register('/deck-worker.js', { scope: '/' })
      const worker = reg.active || reg.waiting || reg.installing
      if (worker && worker.state !== 'activated') {
        await new Promise(resolve => {
          const check = () => { if (worker.state === 'activated') resolve() }
          worker.addEventListener('statechange', check)
          setTimeout(resolve, 4000)
          check()
        })
      }
      return reg
    } catch (err) {
      console.warn('[deck] stream worker unavailable, will fall back to full-download playback', err)
      return null
    }
  })()
  return workerPromise
}

export function getClient () {
  if (clientPromise) return clientPromise
  clientPromise = (async () => {
    const [{ default: WebTorrent }, ice] = await Promise.all([
      import('webtorrent/dist/webtorrent.min.js').catch(err => {
        // A tab from an older build of the site: reload to get the new one.
        if (isStaleBuildError(err)) reloadForUpdate()
        clientPromise = null
        throw err
      }),
      getIceConfig()
    ])
    const client = new WebTorrent({
      dht: false,
      lsd: false,
      utPex: true,
      webSeeds: true,
      maxConns: 40,
      tracker: {
        // Tier 1 + Tier 2: public STUN and our TLS TURN relay on 443 with time-limited credentials.
        rtcConfig: { iceServers: ice.iceServers, sdpSemantics: 'unified-plan', bundlePolicy: 'max-bundle' }
      }
    })
    client.on('error', err => console.warn('[deck] client error', err?.message || err))
    const reg = await registerWorker()
    if (reg?.active) {
      try { client.createServer({ controller: reg }); serverReady = true } catch (err) { console.warn('[deck] stream server', err) }
    }
    startHeartbeats()
    return client
  })()
  return clientPromise
}

export function canStream () { return serverReady }

// Dev-only inspection hook (used by the e2e tests and handy in DevTools).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__seedbox = {
    boxes: () => listBoxes().map(b => ({
      reel: b.reel.slug, role: b.role, route: b.route, ...snapshot(b),
      webSeeds: (b.torrent?.wires || []).filter(w => w.type === 'webSeed').length,
      urlList: b.torrent?.urlList
    }))
  }
}

/** Pick the main video file in a reel. */
export function mainFile (torrent) {
  const files = torrent.files || []
  return files.filter(f => VIDEO_EXT.test(f.name)).sort((a, b) => b.length - a.length)[0] || files[0] || null
}

// ---------- route detection ----------

async function pairKind (pc) {
  const stats = await pc.getStats()
  let pair = null
  const byId = new Map()
  stats.forEach(s => {
    byId.set(s.id, s)
    if (s.type === 'transport' && s.selectedCandidatePairId) pair = s.selectedCandidatePairId
  })
  let selected = pair ? byId.get(pair) : null
  if (!selected) stats.forEach(s => { if (s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded'))) selected = s })
  if (!selected) return null
  const local = byId.get(selected.localCandidateId)
  const remote = byId.get(selected.remoteCandidateId)
  if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') {
    return { kind: 'relay', relayProtocol: local?.relayProtocol || 'tls' }
  }
  return { kind: 'direct' }
}

/** Inspect live connections and decide which tier is actually carrying chunks. */
export async function detectRoute (torrent) {
  const out = { route: 'unknown', direct: 0, relay: 0, webSeeds: 0, relayProtocol: null }
  if (!torrent) return out
  try {
    for (const w of torrent.wires || []) if (w.type === 'webSeed') out.webSeeds++
    // The engine keeps its peers in a Map (an object in older versions).
    const all = torrent._peers
    const peers = all instanceof Map ? [...all.values()] : Object.values(all || {})
    await Promise.all(peers.map(async p => {
      const pc = p?.conn?._pc
      if (p.type !== 'webrtc' || !p.connected || !pc) return
      const k = await pairKind(pc).catch(() => null)
      if (k?.kind === 'relay') { out.relay++; out.relayProtocol = k.relayProtocol } else if (k?.kind === 'direct') out.direct++
    }))
  } catch {}
  if (out.direct) out.route = 'home-p2p'
  else if (out.relay) out.route = 'cafe-relay'
  else if (out.webSeeds) out.route = 'jukebox-https'
  return out
}

function snapshot (box) {
  const t = box.torrent
  return {
    peers: t?.numPeers || 0,
    wires: (t?.wires || []).filter(w => w.type !== 'webSeed').length,
    downloadSpeed: t?.downloadSpeed || 0,
    uploadSpeed: t?.uploadSpeed || 0,
    downloaded: t?.downloaded || 0,
    uploaded: t?.uploaded || 0,
    progress: t?.progress || 0,
    ready: !!t?.ready,
    done: !!t?.done
  }
}

export function boxStats (reelId) {
  const box = boxes.get(reelId)
  return box ? { ...snapshot(box), route: box.route, routeDetail: box.routeDetail } : null
}

// ---------- heartbeats ----------

let hbTimer = null

/** Update the box's route from live connections. A detected route is sticky:
 *  once a reel has finished, its connections close, but the route it used stays. */
async function probeRoute (box) {
  const detail = await detectRoute(box.torrent)
  if (detail.route !== 'unknown' || !box.route) box.route = detail.route
  box.routeDetail = detail
  emit()
}

async function beat (box) {
  if (!box.reelId) return
  await probeRoute(box)
  try {
    const res = await Api.heartbeat({
      reelId: box.reelId,
      role: box.role,
      route: box.route || 'unknown',
      // A deck with zero chunks cannot serve anyone, so it is not a Live Box yet.
      spinning: box.role === 'creator' || !!box.torrent?.done || (box.torrent?.downloaded || 0) > 0,
      // Holds the whole video (a full copy others can rely on).
      complete: box.role === 'creator' || !!box.torrent?.done,
      upBytes: box.torrent?.uploaded || 0,
      // A creator's own file is counted as "downloaded" by the engine when it
      // is hashed; that is not bytes received from anyone, so it does not count.
      downBytes: box.role === 'creator' ? 0 : box.torrent?.downloaded || 0
    })
    box.remoteSignal = res.signal
  } catch {}
  emit()
}

function startHeartbeats () {
  if (hbTimer) return
  hbTimer = setInterval(() => { for (const b of boxes.values()) beat(b) }, HEARTBEAT_MS)
  window.addEventListener('pagehide', () => { for (const b of boxes.values()) if (b.reelId) Api.signOff(b.reelId) })
}

function register (reel, torrent, role) {
  const box = {
    reelId: reel.id,
    reel,
    torrent,
    role,
    // Everyone keeps sharing what they watched while the tab stays open.
    keepSpinning: true,
    route: null,
    routeDetail: null,
    remoteSignal: null,
    startedAt: Date.now()
  }
  boxes.set(reel.id, box)
  torrent.on('wire', () => {
    beat(box)
    // ICE picks the final candidate pair a moment after the wire opens. Small
    // reels on fast Wi-Fi can finish (and close their connections) before the
    // next 15s heartbeat, so look again shortly after each new connection.
    for (const ms of [1000, 2500, 5000]) setTimeout(() => probeRoute(box), ms)
  })
  torrent.on('done', emit)
  setTimeout(() => beat(box), 1500)
  // The sharer's own file: quietly give the server a copy (the Station Shelf).
  if (role === 'creator' && torrent.sbsFile) keepOnShelf(reel, torrent.sbsFile)
  // Bound memory: keep sharing only the most recently watched videos.
  const watched = [...boxes.values()].filter(b => b.role !== 'creator').sort((a, b) => a.startedAt - b.startedAt)
  for (const old of watched.slice(0, Math.max(0, watched.length - MAX_WATCHED_SHARED))) release(old.reelId, { force: true })
  emit()
  return box
}

// ---------- viewer: tune in ----------

/**
 * Load a reel into this tab's deck. Uses the tape label (piece index) from the
 * API when available, so playback can start from the Jukebox mirror even if
 * zero Live Boxes are online; otherwise falls back to the reel link and waits
 * for a peer to share the metadata.
 */
export async function tuneIn (reel) {
  const existing = boxes.get(reel.id)
  if (existing) return existing
  const client = await getClient()
  const ice = await getIceConfig()
  let source = reel.magnetUri
  if (reel.hasTapeLabel) {
    try { source = await Api.tapeLabel(reel.slug) } catch {}
  }
  const already = await client.get(reel.infoHash)
  const torrent = already || client.add(source, {
    announce: [ice.signalUrl],
    urlList: reel.webSeedUrl ? [reel.webSeedUrl] : undefined,
    strategy: 'sequential',
    ...storeOpts()
  })
  if (!already) useShelfWhenNeeded(torrent, reel)
  return register(reel, torrent, 'viewer')
}

const SHELF_GRACE_MS = 5000

/**
 * Peers first: the server's copy (the Station Shelf) is only used when nobody
 * else can send the video, or they can't keep up with playback. A web seed
 * given up front would be pulled from eagerly even with plenty of peers.
 */
function useShelfWhenNeeded (torrent, reel) {
  if (!reel.shelfUrl) return
  const url = new URL(reel.shelfUrl, location.origin).href
  let added = false
  const add = () => {
    if (added || torrent.destroyed) return
    if (!torrent.ready) { torrent.once('ready', add); return }
    added = true
    clearInterval(timer)
    try { torrent.addWebSeed(url) } catch {}
  }
  // Bytes per second the video needs to play smoothly.
  const needed = reel.sizeBytes && reel.durationSec ? reel.sizeBytes / reel.durationSec : 500_000
  const check = () => {
    if (torrent.destroyed || torrent.done) return clearInterval(timer)
    if (!torrent.numPeers || torrent.downloadSpeed < needed) add()
  }
  const timer = setInterval(check, SHELF_GRACE_MS)
  torrent.once('close', () => clearInterval(timer))
  if (!reel.signal?.liveBoxes) {
    // Nobody else has it: start from the shelf straight away.
    add()
  }
}

/** Leave the deck. If keepSpinning, the reel stays loaded and keeps sharing chunks. */
export async function release (reelId, { force = false } = {}) {
  const box = boxes.get(reelId)
  if (!box) return
  if (box.keepSpinning && !force) return
  boxes.delete(reelId)
  Api.signOff(reelId)
  try {
    const client = await getClient()
    if (await client.get(box.torrent.infoHash)) await client.remove(box.torrent.infoHash, { destroyStore: true })
  } catch {}
  emit()
}

export function setKeepSpinning (reelId, value) {
  const box = boxes.get(reelId)
  if (box) { box.keepSpinning = value; emit() }
}

// ---------- creator: spin a reel ----------

/**
 * Hash a local file into a reel entirely in the browser. Returns the live
 * torrent plus a base64 "tape label" for the API. No video bytes are uploaded.
 */
export async function spinFile (file, { webSeedUrl, name } = {}) {
  const client = await getClient()
  const ice = await getIceConfig()
  return new Promise((resolve, reject) => {
    let done = false
    const onErr = err => { if (!done) { done = true; reject(err) } }
    client.once('error', onErr)
    try {
      client.seed(file, {
        name: name || file.name,
        announce: [ice.signalUrl],
        urlList: webSeedUrl ? [webSeedUrl] : undefined,
        comment: 'Broadcast on SeedBoxSocial',
        createdBy: 'SeedBoxSocial',
        // Serve pieces straight from the file: no second copy in memory or storage.
        store: fileStore(file),
        storeCacheSlots: 0
      }, torrent => {
        done = true
        client.removeListener('error', onErr)
        torrent.sbsFile = file
        resolve({
          torrent,
          infoHash: torrent.infoHash,
          magnetUri: torrent.magnetURI,
          tapeLabel: bytesToBase64(torrent.torrentFile)
        })
      })
    } catch (err) { onErr(err) }
  })
}

export function registerCreatorBox (reel, torrent) {
  return register(reel, torrent, 'creator')
}

/** Re-load a reel from the creator's original file; verifies it is the same tape. */
export async function respin (reel, file) {
  const client = await getClient()
  const existing = await client.get(reel.infoHash)
  if (existing) await client.remove(reel.infoHash, { destroyStore: true })
  // Use the original file name, so a renamed copy of the same video still matches.
  const out = await spinFile(file, { webSeedUrl: reel.webSeedUrl, name: reel.fileName || undefined })
  if (out.infoHash !== reel.infoHash) {
    await client.remove(out.infoHash, { destroyStore: true })
    throw new Error(`That isn't the same video as "${reel.title}". Choose the original file.`)
  }
  boxes.delete(reel.id)
  return register(reel, out.torrent, 'creator')
}

/** Drop a video that was prepared for sharing but never published. */
export async function discard (infoHash) {
  if (!infoHash || [...boxes.values()].some(b => b.torrent?.infoHash === infoHash)) return
  try {
    const client = await getClient()
    if (await client.get(infoHash)) await client.remove(infoHash, { destroyStore: true })
  } catch {}
}

function bytesToBase64 (bytes) {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  return btoa(s)
}
