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

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input,
    output,
    tracks: 'primary',
    video: { codec: 'avc', quality: QUALITY_HIGH },
    audio: { codec: 'aac', quality: QUALITY_HIGH },
    showWarnings: false
  })

  const notes = []
  const dropped = conversion.discardedTracks || []
  if (dropped.some(d => d.track.type === 'video') || !conversion.isValid) {
    throw new ConvertError("This browser can't convert this video's format. On an iPhone, set Settings → Camera → Formats → Most Compatible and record again, or export the video as MP4.")
  }
  if (dropped.some(d => d.track.type === 'audio' && d.reason !== 'discarded_by_user')) {
    notes.push("This browser couldn't convert the sound, so the video will be silent.")
  }

  conversion.onProgress = p => onProgress?.(p)
  await conversion.execute()
  const buf = output.target.buffer
  if (!buf) throw new ConvertError('Conversion failed. Please try again.')
  const name = file.name.replace(/\.[^.]+$/, '') + '.mp4'
  return { file: new File([buf], name, { type: 'video/mp4', lastModified: file.lastModified }), notes }
}
