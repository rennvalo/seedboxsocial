import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Api } from '../lib/api.js'
import { getBox, respin } from '../lib/p2p.js'
import { fileFromHandle, recallFile } from '../lib/fileHandles.js'
import { loadCopy, saveCopy } from '../lib/reelCache.js'
import { useApp } from '../state/AppState.jsx'
import { Spinner } from './ui.jsx'

/**
 * Your shared videos play from your own browser, so they go offline when the
 * tab closes. This brings them back automatically when the browser still has
 * permission to read the files, and otherwise offers one button to do it.
 */
export default function OfflineBanner () {
  const { member, spinRequests, refreshMe, notify, demoMode } = useApp()
  const [offline, setOffline] = useState([])
  const [busy, setBusy] = useState(false)
  const [needPick, setNeedPick] = useState(false)
  const [hasHandles, setHasHandles] = useState(false)
  const picker = useRef(null)
  const autoTried = useRef(new Set())
  const [trying, setTrying] = useState(() => new Set())

  const load = useCallback(async () => {
    if (!member) return setOffline([])
    try {
      const { reels } = await Api.member(member.handle)
      // A video with the server's copy (shelfUrl) still plays, but is still
      // brought back here by itself, so peers carry it and spare the server.
      const off = reels.filter(r => !r.isDemo && !getBox(r.id) && !r.signal.creatorOnline && (r.jukeboxSlot !== 'mirror' || r.shelfUrl))
      const handles = await Promise.all(off.map(r => recallFile(r.infoHash)))
      setHasHandles(handles.some(Boolean))
      setOffline(off)
    } catch {}
  }, [member])

  useEffect(() => {
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [load])

  const bringBack = async (reel, file) => {
    await respin(reel, file)
    Api.ackSpinRequests(reel.id).catch(() => {})
    saveCopy(reel.infoHash, file) // next time it comes back by itself
  }

  // Put videos back online by themselves: from the copy kept in this
  // browser, or from the remembered file if the browser still allows it.
  // The banner stays hidden for a video while that is being tried.
  useEffect(() => {
    if (demoMode) return
    for (const reel of offline) {
      if (autoTried.current.has(reel.id)) continue
      autoTried.current.add(reel.id)
      // If the page died while bringing this video back last time (e.g. a
      // phone ran out of memory), don't try again by itself: show the button.
      const crashKey = `sbs.resuming.${reel.infoHash}`
      if (localStorage.getItem(crashKey)) { localStorage.removeItem(crashKey); continue }
      setTrying(s => new Set(s).add(reel.id))
      ;(async () => {
        localStorage.setItem(crashKey, String(Date.now()))
        try {
          const file = (await loadCopy(reel.infoHash, reel.fileName)) || (await fileFromHandle(await recallFile(reel.infoHash)))
          if (file) { await bringBack(reel, file); await load(); refreshMe() }
        } catch {} finally {
          localStorage.removeItem(crashKey)
          setTrying(s => { const n = new Set(s); n.delete(reel.id); return n })
        }
      })()
    }
  }, [offline, demoMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Never ask about a video that plays anyway from the server's copy.
  const shown = offline.filter(r => !trying.has(r.id) && !r.shelfUrl)
  if (demoMode || shown.length === 0) return null

  const fix = async () => {
    setBusy(true)
    let missing = 0
    for (const reel of offline) {
      const file = await fileFromHandle(await recallFile(reel.infoHash), { ask: true })
      if (!file) { missing++; continue }
      try { await bringBack(reel, file) } catch { missing++ }
    }
    setBusy(false)
    await load(); refreshMe()
    if (missing) setNeedPick(true)
    else notify('Your videos are back on the air.')
  }

  const fromPicked = async files => {
    setBusy(true)
    let done = 0
    for (const reel of offline) {
      const file = files.find(f => f.size === reel.sizeBytes && f.name === reel.fileName) || files.find(f => f.size === reel.sizeBytes)
      if (!file) continue
      try { await bringBack(reel, file); done++ } catch {}
    }
    setBusy(false)
    await load(); refreshMe()
    notify(done ? `${done} ${done === 1 ? 'video is' : 'videos are'} back on the air.` : "Those files don't match your videos.", { ms: 6000 })
    if (done) setNeedPick(false)
  }

  const wanted = new Set(spinRequests.map(r => r.reel_id))
  const asked = shown.filter(r => wanted.has(r.id))
  const n = shown.length

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3" data-testid="offline-banner">
      <span className="text-2xl" aria-hidden>📼</span>
      <div className="min-w-0 flex-1 text-sm">
        <b className="text-amber">{n === 1 ? `"${shown[0].title}" is offline.` : `${n} of your videos are offline.`}</b>{' '}
        <span className="text-ink-dim">
          {asked.length > 0 ? `${asked.length === 1 ? 'Someone wants' : 'People want'} to watch. ` : ''}
          {needPick || !hasHandles
            ? `Videos play from your computer, so they stop when this site is closed. Click the button and choose the video ${n === 1 ? 'file' : 'files'} again.`
            : 'Videos play from your computer, so they stop when this site is closed.'}
        </span>
        {n > 1 && <Link to={`/member/${member.handle}`} className="ml-1 text-xs text-ink-faint underline">See which</Link>}
      </div>
      {needPick || !hasHandles
        ? <button className="btn-amber" disabled={busy} onClick={() => picker.current?.click()}>{busy ? <Spinner /> : null} Put {n === 1 ? 'it' : 'them'} back online</button>
        : <button className="btn-amber" disabled={busy} onClick={fix}>{busy ? <Spinner /> : null} Put {n === 1 ? 'it' : 'them'} back online</button>}
      <input ref={picker} type="file" multiple accept="video/mp4,.mp4,.m4v" className="hidden"
        onChange={e => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) fromPicked(fs) }} />
    </div>
  )
}
