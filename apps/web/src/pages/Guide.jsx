import { useEffect, useMemo, useState } from 'react'
import { Api } from '../lib/api.js'
import { demoBoxes } from '../lib/demo.js'
import { useApp } from '../state/AppState.jsx'
import ReelCard from '../components/ReelCard.jsx'
import { Spinner } from '../components/ui.jsx'

export default function Guide () {
  const { demoMode, scenario, setDropOpen } = useApp()
  const [reels, setReels] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    const load = () => Api.reels().then(r => alive && (setReels(r.reels), setError(null))).catch(e => alive && setError(e.message))
    load()
    const t = setInterval(load, 20_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  // Playable videos first, then newest first.
  const rows = useMemo(() => (reels || []).map(r => {
    const jukebox = r.jukeboxSlot === 'mirror' || (demoMode && r.jukeboxSlot === 'simulated')
    const boxes = demoMode ? demoBoxes(r, scenario) : r.signal.liveBoxes
    return { reel: r, boxes, jukebox, live: boxes > 0 || jukebox }
  }).sort((a, b) => (b.live - a.live) || (b.reel.createdAt - a.reel.createdAt)), [reels, demoMode, scenario])

  return (
    <div className="space-y-6">
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div className="absolute inset-0 opacity-[0.07]" style={{ background: 'repeating-linear-gradient(to bottom, #fff 0 1px, transparent 1px 4px)' }} />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-amber">Now broadcasting · Channel 3</p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Home videos, straight from your computer</h1>
            <p className="mt-2 max-w-xl text-ink-dim">Pick a video and send the link. No uploading and no accounts: it plays from your computer to theirs.</p>
          </div>
          <button className="btn-amber shrink-0 px-6 py-3 text-base" onClick={() => setDropOpen(true)}>＋ Share a video</button>
        </div>
      </section>

      {error && <div className="card border-onair/40 p-4 text-sm text-onair">Technical difficulties: {error}</div>}
      {!reels && !error && <div className="flex items-center gap-2 text-ink-dim"><Spinner /> Warming up the tubes…</div>}
      {reels && rows.length === 0 && (
        <div className="card p-10 text-center text-ink-dim">Nothing on the air yet. Be the first to share a video!</div>
      )}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ reel, boxes, jukebox }) => <ReelCard key={reel.id} reel={reel} boxes={boxes} jukebox={jukebox} />)}
      </div>
    </div>
  )
}
