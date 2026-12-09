// Remembers which file on this computer each shared video came from, so the
// site can put it back online later without asking the creator to find it.
// Uses the File System Access API where the browser has it (Chrome, Edge);
// elsewhere these helpers quietly do nothing and the user picks the file.

const DB = 'sbs-files'
const STORE = 'handles'

function open () {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx (mode, fn) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const out = fn(t.objectStore(STORE))
    t.oncomplete = () => { db.close(); resolve(out?.result) }
    t.onerror = () => { db.close(); reject(t.error) }
  })
}

export const canRemember = () => typeof window !== 'undefined' && 'showOpenFilePicker' in window

export async function rememberFile (infoHash, handle) {
  if (!handle) return
  try { await tx('readwrite', s => s.put(handle, infoHash)) } catch {}
}

export async function recallFile (infoHash) {
  try { return (await tx('readonly', s => s.get(infoHash))) || null } catch { return null }
}

export async function forgetFile (infoHash) {
  try { await tx('readwrite', s => s.delete(infoHash)) } catch {}
}

/**
 * Get the File behind a remembered handle. With `ask`, prompts for permission
 * (needs a click); without it, only succeeds if permission is already granted.
 */
export async function fileFromHandle (handle, { ask = false } = {}) {
  if (!handle?.getFile) return null
  try {
    let state = await handle.queryPermission?.({ mode: 'read' })
    if (state !== 'granted' && ask) state = await handle.requestPermission?.({ mode: 'read' })
    if (state !== 'granted') return null
    return await handle.getFile()
  } catch { return null }
}

/** Open the system file picker and return { file, handle }, or null if cancelled. */
export async function pickVideo ({ anyVideo = false } = {}) {
  try {
    const accept = anyVideo
      ? { 'video/*': ['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.3gp'] }
      : { 'video/mp4': ['.mp4', '.m4v'] }
    const [handle] = await window.showOpenFilePicker({
      types: [{ description: 'Videos', accept }],
      excludeAcceptAllOption: false
    })
    return { file: await handle.getFile(), handle }
  } catch (err) {
    if (err?.name === 'AbortError') return null
    throw err
  }
}
