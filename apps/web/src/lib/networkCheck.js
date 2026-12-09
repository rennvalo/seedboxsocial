import { Api } from './api.js'

/**
 * Network health self-test.
 *
 * Fetches probe targets + short-lived relay credentials from /api/network-check,
 * then probes three things in parallel straight from the browser:
 *
 *   stun    – can we learn our public address over UDP? (and is the NAT symmetric?)
 *   turn443 – can we allocate a relay over TLS on TCP 443? (the cafe-Wi-Fi lifeline)
 *   signal  – can we open the wss:// signaling socket?
 *
 * and classifies the network:
 *   'home'   → Tier 1, direct WebRTC between decks is likely to work
 *   'cafe'   → Tier 2, direct is blocked/symmetric NAT, relay on 443 works
 *   'locked' → Tier 3, only plain HTTPS gets through → Jukebox mirrors
 */

const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(resolve => setTimeout(() => resolve(fallback), ms))])

async function gatherCandidates ({ iceServers, policy = 'all', timeoutMs = 4000 }) {
  if (typeof RTCPeerConnection === 'undefined') return { error: 'WebRTC unavailable', candidates: [] }
  const pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: policy })
  const candidates = []
  try {
    pc.createDataChannel('probe')
    const done = new Promise(resolve => {
      pc.onicecandidate = e => {
        if (!e.candidate) return resolve()
        const c = e.candidate
        // Older browsers only expose the raw candidate string.
        const parts = (c.candidate || '').split(' ')
        candidates.push({
          type: c.type || parts[7],
          protocol: c.protocol || parts[2],
          address: c.address || parts[4],
          port: c.port || Number(parts[5]),
          relatedPort: c.relatedPort || Number(parts[parts.indexOf('rport') + 1]) || null,
          relayProtocol: c.relayProtocol || null,
          url: c.url || null
        })
      }
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
    })
    await pc.setLocalDescription(await pc.createOffer())
    await withTimeout(done, timeoutMs)
  } catch (err) {
    return { error: err.message, candidates }
  } finally {
    pc.close()
  }
  return { candidates }
}

async function probeStun (stunUrls) {
  if (!stunUrls?.length) return { ok: false, skipped: true, note: 'No STUN servers configured' }
  const t0 = performance.now()
  // One iceServer entry per STUN URL so we can compare mapped ports (NAT type).
  const { candidates, error } = await gatherCandidates({ iceServers: stunUrls.map(urls => ({ urls })) })
  const srflx = candidates.filter(c => c.type === 'srflx')
  if (!srflx.length) return { ok: false, ms: Math.round(performance.now() - t0), note: error || 'UDP to STUN blocked' }
  // Same local port mapped to different public ports by different servers → symmetric NAT.
  const byBase = new Map()
  for (const c of srflx) {
    if (!c.relatedPort) continue
    const set = byBase.get(c.relatedPort) || new Set()
    set.add(c.port)
    byBase.set(c.relatedPort, set)
  }
  const symmetric = [...byBase.values()].some(s => s.size > 1)
  return { ok: true, ms: Math.round(performance.now() - t0), publicAddress: srflx[0].address, symmetricNat: symmetric }
}

async function probeTurn (urls, iceServers) {
  const turnEntry = iceServers.find(s => s.username)
  if (!urls?.length || !turnEntry) return { ok: false, skipped: true, note: 'Relay not configured on this server' }
  const t0 = performance.now()
  const { candidates, error } = await gatherCandidates({
    iceServers: [{ urls, username: turnEntry.username, credential: turnEntry.credential }],
    policy: 'relay',
    timeoutMs: 6000
  })
  const relay = candidates.find(c => c.type === 'relay')
  return relay
    ? { ok: true, ms: Math.round(performance.now() - t0), relayProtocol: relay.relayProtocol || 'tls' }
    : { ok: false, ms: Math.round(performance.now() - t0), note: error || 'Relay on 443 unreachable' }
}

function probeSignal (url) {
  return new Promise(resolve => {
    const t0 = performance.now()
    let ws
    const finish = r => { try { ws?.close() } catch {} resolve({ ...r, ms: Math.round(performance.now() - t0) }) }
    const timer = setTimeout(() => finish({ ok: false, note: 'Signal socket timed out' }), 5000)
    try {
      ws = new WebSocket(url)
      ws.onopen = () => { clearTimeout(timer); finish({ ok: true }) }
      ws.onerror = () => { clearTimeout(timer); finish({ ok: false, note: 'Signal socket refused' }) }
    } catch (err) {
      clearTimeout(timer)
      finish({ ok: false, note: err.message })
    }
  })
}

export function classify ({ stun, turn443, signal }) {
  if (!signal.ok) return 'locked' // without signaling no deck can find another: HTTPS only
  if (stun.ok && !stun.symmetricNat) return 'home'
  if (turn443.ok) return 'cafe'
  if (stun.ok) return 'home' // symmetric NAT but no relay: direct may still work with a friendly peer
  return 'locked'
}

export const NETWORK_INFO = {
  home: { label: 'Open Wi-Fi', route: 'home-p2p', blurb: 'Direct deck-to-deck connections available. Full speed, zero server bandwidth.' },
  cafe: { label: 'Restricted Wi-Fi', route: 'cafe-relay', blurb: 'Direct connections are blocked here. Using the encrypted relay on port 443.' },
  locked: { label: 'Locked-Down Wi-Fi', route: 'jukebox-https', blurb: 'Only plain HTTPS gets through. Reels with a Jukebox slot will still play.' },
  checking: { label: 'Checking…', route: 'unknown', blurb: 'Running the network self-test.' },
  error: { label: 'Unknown', route: 'unknown', blurb: 'Could not reach the network-check service.' }
}

export async function runNetworkCheck () {
  const cfg = await Api.networkCheck()
  const [stun, turn443, signal] = await Promise.all([
    probeStun(cfg.probes.stun),
    probeTurn(cfg.probes.turn443, cfg.iceServers),
    probeSignal(cfg.probes.signal)
  ])
  const results = { stun, turn443, signal }
  return { kind: classify(results), results, config: cfg, at: Date.now() }
}
