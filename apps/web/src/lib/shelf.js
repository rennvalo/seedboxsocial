// Quietly hands the server a copy of a video the member just shared, so it
// keeps playing after they close the tab (the "Station Shelf"). Nothing here
// is shown on screen: if the server has no room, or the upload is interrupted,
// the video simply stays peer-to-peer as before, and the copy resumes the next
// time the sharer's video comes back online.
import { Api } from './api.js'

const inFlight = new Set()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function keepOnShelf (reel, file) {
  if (!reel?.id || !file || reel.isDemo || inFlight.has(reel.id)) return
  inFlight.add(reel.id)
  try {
    let st = await Api.shelfStart(reel.id)
    let failures = 0
    while (st?.status === 'uploading') {
      if (st.sizeBytes !== file.size) return
      const from = st.verifiedBytes
      const to = Math.min(from + st.chunkBytes, file.size)
      try {
        st = await Api.shelfPart(reel.id, from, file.slice(from, to))
        failures = 0
      } catch (err) {
        // 4xx: the server won't take it (cancelled, mismatch): stop quietly.
        if (err.status && err.status < 500 && err.status !== 429) return
        if (++failures > 4) return
        await sleep(2000 * 2 ** failures)
        st = await Api.shelfStatus(reel.id)
      }
    }
  } catch {
    // Offline, not signed in, shelf turned off: nothing to do.
  } finally {
    inFlight.delete(reel.id)
  }
}
