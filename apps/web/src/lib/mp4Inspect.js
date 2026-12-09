// Validates that a local file is a web-friendly MP4 (H.264 video + AAC audio)
// by walking its ISO-BMFF box tree in the browser. Nothing is uploaded.

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'udta'])
const MAX_MOOV = 64 * 1024 * 1024

const fourcc = (dv, off) => String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3))

async function readSlice (file, start, end) {
  return new DataView(await file.slice(start, end).arrayBuffer())
}

/** List top-level boxes without reading their payloads. */
async function topLevelBoxes (file) {
  const boxes = []
  let off = 0
  while (off + 8 <= file.size && boxes.length < 64) {
    const dv = await readSlice(file, off, Math.min(off + 16, file.size))
    let size = dv.getUint32(0)
    const type = fourcc(dv, 4)
    let header = 8
    if (size === 1) {
      if (dv.byteLength < 16) break
      size = Number(dv.getBigUint64(8))
      header = 16
    } else if (size === 0) {
      size = file.size - off
    }
    if (size < header) break
    boxes.push({ type, start: off, size, header })
    off += size
  }
  return boxes
}

function walk (dv, start, end, visit, depth = 0) {
  let off = start
  while (off + 8 <= end) {
    let size = dv.getUint32(off)
    const type = fourcc(dv, off + 4)
    let header = 8
    if (size === 1) { size = Number(dv.getBigUint64(off + 8)); header = 16 }
    if (size === 0) size = end - off
    if (size < header || off + size > end) break
    visit(type, off, size, header, depth)
    if (CONTAINERS.has(type)) walk(dv, off + header, off + size, visit, depth + 1)
    off += size
  }
}

export async function inspectMp4 (file) {
  const result = { ok: false, container: null, video: null, audio: null, faststart: null, problems: [], warnings: [] }
  const nameOk = /\.(mp4|m4v)$/i.test(file.name)
  if (!nameOk && file.type !== 'video/mp4') {
    result.problems.push('That is not an MP4 tape. Export as .mp4 (H.264 + AAC) and try again.')
    return result
  }
  let boxes
  try { boxes = await topLevelBoxes(file) } catch { boxes = [] }
  const ftyp = boxes.find(b => b.type === 'ftyp')
  const moov = boxes.find(b => b.type === 'moov')
  const mdat = boxes.find(b => b.type === 'mdat')
  if (!ftyp || !moov) {
    result.problems.push('Could not find the MP4 header (ftyp/moov). The file may be damaged or not really MP4.')
    return result
  }
  const fdv = await readSlice(file, ftyp.start + ftyp.header, ftyp.start + Math.min(ftyp.size, 64))
  result.container = fourcc(fdv, 0).trim()
  result.faststart = !mdat || moov.start < mdat.start
  if (!result.faststart) result.warnings.push('Header is at the end of the file ("not fast-start"). It will still play, but starts a bit slower.')
  if (moov.size > MAX_MOOV) {
    result.problems.push('MP4 header is unusually large; please re-export the file.')
    return result
  }

  const dv = await readSlice(file, moov.start, moov.start + moov.size)
  const tracks = []
  let current = null
  walk(dv, moov.header, moov.size, (type, off, size, header) => {
    if (type === 'trak') { current = { handler: null, codec: null }; tracks.push(current) }
    if (!current) return
    if (type === 'hdlr' && off + header + 12 <= dv.byteLength) current.handler = fourcc(dv, off + header + 8)
    if (type === 'stsd' && off + header + 16 <= dv.byteLength) current.codec = fourcc(dv, off + header + 8 + 4)
  })

  const video = tracks.find(t => t.handler === 'vide')
  const audio = tracks.find(t => t.handler === 'soun')
  result.video = video?.codec || null
  result.audio = audio?.codec || null

  if (!video) result.problems.push('No video track found.')
  else if (!['avc1', 'avc3'].includes(video.codec)) {
    const names = { hvc1: 'HEVC/H.265', hev1: 'HEVC/H.265', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4 Part 2' }
    result.problems.push(`Video is ${names[video.codec] || video.codec}, but the deck needs H.264 for every browser. Re-export as H.264.`)
  }
  if (audio && audio.codec !== 'mp4a') result.problems.push(`Audio is ${audio.codec}; please use AAC.`)
  if (!audio) result.warnings.push('No audio track. A silent film! Very artsy.')

  result.ok = result.problems.length === 0
  return result
}

/** Loads the file into a hidden <video> to read duration and grab a thumbnail. */
export function probeVideo (file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'metadata'
    v.playsInline = true
    let settled = false
    const done = out => {
      if (settled) return
      settled = true
      URL.revokeObjectURL(url)
      v.removeAttribute('src')
      v.load()
      resolve(out)
    }
    const timer = setTimeout(() => done({ playable: false, duration: null, thumb: null, width: 0, height: 0 }), 15000)
    v.onerror = () => { clearTimeout(timer); done({ playable: false, duration: null, thumb: null, width: 0, height: 0 }) }
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(2, (v.duration || 0) / 3)
    }
    v.onseeked = () => {
      clearTimeout(timer)
      let thumb = null
      try {
        const w = 320
        const h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16))
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        c.getContext('2d').drawImage(v, 0, 0, w, h)
        thumb = c.toDataURL('image/jpeg', 0.72)
      } catch {}
      done({ playable: true, duration: v.duration, thumb, width: v.videoWidth, height: v.videoHeight })
    }
    v.src = url
  })
}
