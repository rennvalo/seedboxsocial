// Small helpers for reel links (magnet URIs). The browser builds the link; the
// API only validates it and makes sure our signal server and any Jukebox
// mirror (ws=) are included.

const HEX40 = /^[a-f0-9]{40}$/

export function isInfoHash (s) {
  return typeof s === 'string' && HEX40.test(s)
}

export function parseMagnet (uri) {
  if (typeof uri !== 'string' || !uri.startsWith('magnet:?')) return null
  const params = new URLSearchParams(uri.slice('magnet:?'.length))
  const xt = params.getAll('xt').find(v => v.toLowerCase().startsWith('urn:btih:'))
  if (!xt) return null
  const hash = xt.slice('urn:btih:'.length).toLowerCase()
  if (!isInfoHash(hash)) return null
  return {
    infoHash: hash,
    name: params.get('dn') || null,
    announce: params.getAll('tr'),
    webSeeds: params.getAll('ws')
  }
}

/** Rebuild a canonical link: xt, dn, our signal server(s), web seeds. */
export function buildMagnet ({ infoHash, name, announce = [], webSeeds = [] }) {
  const parts = [`xt=urn:btih:${infoHash}`]
  if (name) parts.push(`dn=${encodeURIComponent(name)}`)
  for (const tr of [...new Set(announce)]) parts.push(`tr=${encodeURIComponent(tr)}`)
  for (const ws of [...new Set(webSeeds)]) parts.push(`ws=${encodeURIComponent(ws)}`)
  return `magnet:?${parts.join('&')}`
}

export function isAllowedWebSeed (url, allowInsecure) {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return true
    return allowInsecure && u.protocol === 'http:'
  } catch {
    return false
  }
}
