// Turns any video the browser can read (iPhone .mov, HEVC/H.265, VP9, AV1,
// WebM...) into a web-friendly MP4 (H.264 video + AAC audio) right in the
// browser, so people never have to export anything themselves. Nothing is
// uploaded. Uses WebCodecs through mediabunny, loaded only when needed.
//
// Tracks that are already H.264 / AAC are copied as they are (a .mov from an
// iPhone set to "Most Compatible" takes a second or two); anything else is
// re-encoded, which takes roughly as long as the video plays on a phone.

const MAX_CONVERT_BYTES = 2 * 1024 ** 3

export class ConvertError extends Error {}

/**
 * @param {File} file
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<{ file: File, notes: string[] }>}
 */
export async function convertToWebMp4 (file, onProgress) {
  if (file.size > MAX_CONVERT_BYTES) throw new ConvertError('This video is too big to convert in the browser (over 2 GB). Please export it as MP4 first.')
  if (typeof VideoEncoder === 'undefined') throw new ConvertError("This browser can't convert videos. Try Chrome, Edge or Safari, or export the video as MP4 first.")

  const { Input, Output, Conversion, BlobSource, BufferTarget, ALL_FORMATS, Mp4OutputFormat, QUALITY_HIGH } = await import('mediabunny')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    if (!(await input.getPrimaryVideoTrack())) throw new ConvertError('No video found in this file.')
  } catch (err) {
    if (err instanceof ConvertError) throw err
    throw new ConvertError("This file isn't a video we can read.")
  }

  const track = await input.getPrimaryVideoTrack()
  const w = await track.displayWidth
  const h = await track.displayHeight
  const longSide = Math.max(w, h) || 1920

  // Phone encoders (iOS Safari especially) refuse some settings, such as 4K
  // or 60 fps H.264, with "this encoder configuration is not supported". So
  // try the full size first, then step down until the device accepts it.
  // Last resort: drop the sound, in case the audio encoder is what's missing.
  const attempts = [
    { long: null },
    { long: 1920 },
    { long: 1280, fps: 30 },
    { long: 854, fps: 30 },
    { long: 854, fps: 30, silent: true }
  ].filter(a => !a.long || a.long < longSide)

  let lastErr
  for (const a of attempts) {
    const video = { codec: 'avc', quality: QUALITY_HIGH }
    if (a.long) {
      const s = a.long / longSide
      video.width = Math.max(2, Math.round((w * s) / 2) * 2)
      video.height = Math.max(2, Math.round((h * s) / 2) * 2)
      video.fit = 'contain'
    }
    if (a.fps) video.frameRate = a.fps
    try {
      onProgress?.(0)
      const out = await runConversion({ Output, Conversion, BufferTarget, Mp4OutputFormat, QUALITY_HIGH }, input, video, a.silent, onProgress)
      const name = file.name.replace(/\.[^.]+$/, '') + '.mp4'
      if (a.long) out.notes.push(`Resized to ${Math.max(video.width, video.height)}p so this device could convert it.`)
      if (a.silent) out.notes.push("This device couldn't convert the sound, so the video will be silent.")
      return { file: new File([out.buf], name, { type: 'video/mp4', lastModified: file.lastModified }), notes: out.notes }
    } catch (err) {
      if (err instanceof ConvertError) throw err
      lastErr = err
      console.warn('[convert] attempt failed', a, err?.message || err)
    }
  }
  console.warn('[convert] giving up', lastErr)
  throw new ConvertError("This device couldn't convert this video. On an iPhone, set Settings → Camera → Formats → Most Compatible and record again, or share it from a computer.")
}

async function runConversion (mb, input, video, silent, onProgress) {
  const { Output, Conversion, BufferTarget, Mp4OutputFormat, QUALITY_HIGH } = mb
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input,
    output,
    tracks: 'primary',
    video,
    audio: silent ? { discard: true } : { codec: 'aac', quality: QUALITY_HIGH },
    showWarnings: false
  })
  const notes = []
  const dropped = conversion.discardedTracks || []
  const videoDrop = dropped.find(d => d.track.type === 'video')
  // The encoder said no to these settings: let the caller try smaller ones.
  if (videoDrop?.reason === 'no_encodable_target_codec') throw new Error('encoder refused these settings')
  if (videoDrop || !conversion.isValid) {
    throw new ConvertError("This device can't read this video's format. On an iPhone, set Settings → Camera → Formats → Most Compatible and record again, or share it from a computer.")
  }
  if (!silent && dropped.some(d => d.track.type === 'audio' && d.reason !== 'discarded_by_user')) {
    notes.push("This device couldn't convert the sound, so the video will be silent.")
  }
  conversion.onProgress = p => onProgress?.(p)
  await conversion.execute()
  const buf = output.target.buffer
  if (!buf) throw new Error('no output')
  return { buf, notes }
}
