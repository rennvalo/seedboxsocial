// Thin client for the metadata API. Video bytes only go through here for the
// quiet Station Shelf upload (shelf.js).

const TOKEN_KEY = 'sbs.memberToken'
const CLIENT_KEY = 'sbs.clientId'

export function getToken () {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export function setToken (t) {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY) } catch {}
}

/** Stable per-tab-family id used for box heartbeats. */
export function getClientId () {
  let id = null
  try { id = sessionStorage.getItem(CLIENT_KEY) } catch {}
  if (!id) {
    id = 'deck-' + crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    try { sessionStorage.setItem(CLIENT_KEY, id) } catch {}
  }
  return id
}

export class ApiError extends Error {
  constructor (status, message) { super(message); this.status = status }
}

export async function api (path, { method = 'GET', body, raw = false, signal } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal })
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, `HTTP ${res.status}`)
    return res
  }
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch {}
  if (!res.ok) throw new ApiError(res.status, data?.error || `Technical difficulties (HTTP ${res.status})`)
  return data
}

export const Api = {
  reels: () => api('/api/reels'),
  reel: slug => api(`/api/reels/${encodeURIComponent(slug)}`),
  tapeLabel: async slug => new Uint8Array(await (await api(`/api/reels/${encodeURIComponent(slug)}/tape-label`, { raw: true })).arrayBuffer()),
  createReel: body => api('/api/reels', { method: 'POST', body }),
  deleteReel: id => api(`/api/reels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  pingCreator: id => api(`/api/reels/${encodeURIComponent(id)}/spin-requests`, { method: 'POST', body: { clientId: getClientId() } }),
  member: handle => api(`/api/members/${encodeURIComponent(handle)}`),
  me: () => api('/api/me'),
  join: (handle, displayName) => api('/api/members', { method: 'POST', body: { handle, displayName } }),
  ackSpinRequests: reelId => api('/api/me/spin-requests/ack', { method: 'POST', body: reelId ? { reelId } : {} }),
  networkCheck: () => api('/api/network-check'),
  shelfStart: id => api(`/api/reels/${encodeURIComponent(id)}/shelf`, { method: 'POST' }),
  shelfStatus: id => api(`/api/reels/${encodeURIComponent(id)}/shelf`),
  shelfPart: async (id, offset, blob) => {
    const token = getToken()
    const res = await fetch(`/api/reels/${encodeURIComponent(id)}/shelf/part?offset=${offset}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: blob
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, data?.error || `HTTP ${res.status}`)
    return data
  },
  heartbeat: body => api('/api/boxes/heartbeat', { method: 'POST', body: { clientId: getClientId(), ...body } }),
  signOff: reelId => {
    const payload = JSON.stringify({ clientId: getClientId(), reelId })
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/boxes/sign-off', new Blob([payload], { type: 'application/json' }))
    } else {
      fetch('/api/boxes/sign-off', { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload, keepalive: true }).catch(() => {})
    }
  }
}
