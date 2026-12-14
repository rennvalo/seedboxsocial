import { createHash } from 'node:crypto'

// A "tape label" is the small bencoded piece index a creator's browser builds
// locally when it starts spinning a reel. Viewers fetch it from the API so they
// can start pulling chunks immediately, even from a Jukebox HTTPS mirror when
// no Live Boxes are around. We only need to find the raw bytes of the `info`
// dictionary to verify its SHA-1 matches the reel's info hash.

const C_0 = 0x30
const C_9 = 0x39

function skip (buf, i) {
  const c = buf[i]
  if (c === 0x69) { // i<int>e
    const end = buf.indexOf(0x65, i)
    if (end < 0) throw new Error('bad int')
    return end + 1
  }
  if (c === 0x6c || c === 0x64) { // l...e  d...e
    i++
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('unterminated')
      i = skip(buf, i)
    }
    return i + 1
  }
  if (c >= C_0 && c <= C_9) { // <len>:<bytes>
    const colon = buf.indexOf(0x3a, i)
    if (colon < 0) throw new Error('bad string')
    const len = Number(buf.subarray(i, colon).toString('latin1'))
    if (!Number.isInteger(len) || len < 0) throw new Error('bad length')
    const end = colon + 1 + len
    if (end > buf.length) throw new Error('string overflow')
    return end
  }
  throw new Error('unknown token')
}

function readString (buf, i) {
  const colon = buf.indexOf(0x3a, i)
  const len = Number(buf.subarray(i, colon).toString('latin1'))
  return { value: buf.subarray(colon + 1, colon + 1 + len), next: colon + 1 + len }
}

/** Returns the hex SHA-1 of the top-level `info` dict, or null if absent / malformed. */
export function tapeLabelInfoHash (buf) {
  try {
    if (buf[0] !== 0x64) return null
    let i = 1
    while (i < buf.length && buf[i] !== 0x65) {
      const key = readString(buf, i)
      const valueStart = key.next
      const valueEnd = skip(buf, valueStart)
      if (key.value.toString('latin1') === 'info') {
        return createHash('sha1').update(buf.subarray(valueStart, valueEnd)).digest('hex')
      }
      i = valueEnd
    }
    return null
  } catch {
    return null
  }
}

/** Minimal bencode decoder (strings stay Buffers). Returns { value, next }. */
function decode (buf, i) {
  const c = buf[i]
  if (c === 0x69) {
    const end = buf.indexOf(0x65, i)
    if (end < 0) throw new Error('bad int')
    return { value: Number(buf.subarray(i + 1, end).toString('latin1')), next: end + 1 }
  }
  if (c === 0x6c) {
    const out = []
    i++
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('unterminated')
      const d = decode(buf, i); out.push(d.value); i = d.next
    }
    return { value: out, next: i + 1 }
  }
  if (c === 0x64) {
    const out = {}
    i++
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('unterminated')
      const k = readString(buf, i)
      const d = decode(buf, k.next)
      out[k.value.toString('latin1')] = d.value
      i = d.next
    }
    return { value: out, next: i + 1 }
  }
  if (c >= C_0 && c <= C_9) {
    const end = skip(buf, i)
    const colon = buf.indexOf(0x3a, i)
    return { value: buf.subarray(colon + 1, end), next: end }
  }
  throw new Error('unknown token')
}

/**
 * The piece index inside a tape label: piece length, total length and the
 * SHA-1 of every piece. Used to check a server copy byte for byte.
 * Returns null if malformed. Multi-file reels are reported as such.
 */
export function readPieces (buf) {
  try {
    const { value } = decode(Buffer.from(buf), 0)
    const info = value?.info
    if (!info || !Buffer.isBuffer(info.pieces)) return null
    const pieceLength = info['piece length']
    if (!Number.isInteger(pieceLength) || pieceLength <= 0) return null
    const multiFile = Array.isArray(info.files)
    const length = multiFile
      ? info.files.reduce((n, f) => n + (Number(f.length) || 0), 0)
      : info.length
    if (!Number.isInteger(length) || length <= 0) return null
    const count = Math.ceil(length / pieceLength)
    if (info.pieces.length !== count * 20) return null
    return { pieceLength, length, count, pieces: info.pieces, multiFile }
  } catch {
    return null
  }
}
