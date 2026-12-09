// Keeps a private copy of each video you share inside this browser's own
// storage, so the site can put your videos back online by itself the next
// time you open it, in any browser, without asking you to find the files.
//
// Where the copy lives:
//  - the browser's private file storage (OPFS) when it can write there
//    natively (Chrome, Edge, Firefox, Safari 26+): streamed, no memory spike;
//  - otherwise IndexedDB (older Safari, e.g. iOS 17).
// Copies are skipped when the browser's storage quota can't fit them, and are
// deleted when you remove the video. The copy never leaves the device.

const DIR = 'my-videos'
const DB = 'sbs-copies'
const STORE = 'copies'
const MARGIN = 200 * 1024 * 1024 // leave room for everything else
const IDB_MAX = 150 * 1024 * 1024

const useOpfs = () => !!globalThis.__sbsNativeFileWrite && !!navigator.storage?.getDirectory

async function dir () {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(DIR, { create: true })
}

function idb () {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbTx (mode, fn) {
  const db = await idb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    t.oncomplete = () => { db.close(); resolve(req?.result) }
    t.onerror = () => { db.close(); reject(t.error) }
    t.onabort = () => { db.close(); reject(t.error) }
  })
}

let persistAsked = false
function askToKeep () {
  // Ask the browser not to clear our storage when space runs low. Chrome and
  // Safari decide silently; Firefox would show a prompt, so skip it there.
  if (persistAsked || /Firefox\//.test(navigator.userAgent)) return
  persistAsked = true
  navigator.storage?.persist?.().catch(() => {})
}

async function fits (bytes) {
  try {
    const { quota, usage } = await navigator.storage.estimate()
    if (!quota) return true
    return usage + bytes + MARGIN < quota
  } catch { return true }
}

/** Save a copy of a shared video. Never throws; returns true if saved. */
export async function saveCopy (infoHash, file) {
  if (!infoHash || !file) return false
  try {
    // Older Safari (iOS 17) can only keep the copy in IndexedDB, which may
    // pass it through memory: only do that for small videos there.
    if (!useOpfs() && file.size > IDB_MAX) return false
    if (await hasCopy(infoHash, file.size)) return true
    if (!(await fits(file.size))) return false
    askToKeep()
    if (useOpfs()) {
      const fh = await (await dir()).getFileHandle(infoHash, { create: true })
      const w = await fh.createWritable()
      await file.stream().pipeTo(w)
    } else {
      await idbTx('readwrite', s => s.put(new Blob([file], { type: file.type || 'video/mp4' }), infoHash))
    }
    return true
  } catch (err) {
    console.warn('[copy] could not keep a copy', err?.message || err)
    dropCopy(infoHash)
    return false
  }
}

/** The saved copy as a File, or null. */
export async function loadCopy (infoHash, name = 'video.mp4') {
  try {
    let blob = null
    if (useOpfs()) {
      blob = await (await (await dir()).getFileHandle(infoHash)).getFile()
    } else {
      blob = await idbTx('readonly', s => s.get(infoHash))
    }
    if (!blob || !blob.size) return null
    return blob instanceof File ? blob : new File([blob], name, { type: blob.type || 'video/mp4' })
  } catch { return null }
}

async function hasCopy (infoHash, size) {
  const f = await loadCopy(infoHash)
  return !!f && f.size === size
}

export async function dropCopy (infoHash) {
  try {
    if (useOpfs()) await (await dir()).removeEntry(infoHash)
    else await idbTx('readwrite', s => s.delete(infoHash))
  } catch {}
}
