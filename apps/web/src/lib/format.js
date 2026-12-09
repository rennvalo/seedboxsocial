export function formatBytes (n, digits = 1) {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : digits)} ${units[i]}`
}

export function formatSpeed (bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0.0 Mb/s'
  const mbit = (bytesPerSec * 8) / 1e6
  if (mbit < 0.1) return `${((bytesPerSec * 8) / 1e3).toFixed(0)} kb/s`
  return `${mbit.toFixed(1)} Mb/s`
}

export function formatDuration (sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--'
  const s = Math.floor(sec % 60)
  const m = Math.floor((sec / 60) % 60)
  const h = Math.floor(sec / 3600)
  const pad = n => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export function timeAgo (ts) {
  const d = (Date.now() - ts) / 1000
  if (d < 60) return 'just now'
  if (d < 3600) return `${Math.floor(d / 60)}m ago`
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`
  return `${Math.floor(d / 86400)}d ago`
}

/** Broadcast-guide signal label for a box count. */
export function signalLabel (boxes, jukebox) {
  if (boxes <= 0) return jukebox ? { text: 'Jukebox Only', level: 1, tone: 'cyan' } : { text: 'Off-Air', level: 0, tone: 'off' }
  if (boxes === 1) return { text: 'Weak Signal', level: 1, tone: 'amber' }
  if (boxes <= 3) return { text: 'Fair Signal', level: 2, tone: 'amber' }
  if (boxes <= 6) return { text: 'Strong Signal', level: 3, tone: 'good' }
  return { text: 'Crystal Clear', level: 4, tone: 'good' }
}

export const FORMAT_TAGS = ['VHS Rip', 'MiniDV', 'Camcorder', 'Home Movie']

export const ROUTE_INFO = {
  'home-p2p': { label: 'Home Direct P2P', short: 'Home P2P', tone: 'good', tier: 1, detail: 'Decks are talking device-to-device over WebRTC. Zero server bandwidth.' },
  'cafe-relay': { label: 'Cafe TLS Relay (Port 443)', short: 'Cafe Relay', tone: 'amber', tier: 2, detail: 'This network blocks direct connections, so chunks ride an encrypted TURN relay on port 443.' },
  'jukebox-https': { label: 'Jukebox HTTPS Stream', short: 'Jukebox HTTPS', tone: 'cyan', tier: 3, detail: 'Locked-down Wi-Fi or no Live Boxes: pulling chunks from the 24/7 Jukebox mirror over plain HTTPS.' },
  unknown: { label: 'Tuning…', short: 'Tuning', tone: 'dim', tier: 0, detail: 'Looking for Live Boxes and the best route.' },
  'dead-air': { label: 'Dead Air', short: 'Dead Air', tone: 'off', tier: 0, detail: 'Nobody has this reel loaded and there is no Jukebox slot.' }
}

export function hashString (s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
