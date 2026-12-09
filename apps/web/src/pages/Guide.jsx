import { useEffect, useMemo, useState } from 'react'
import { Api } from '../lib/api.js'
import { demoBoxes } from '../lib/demo.js'
import { FORMAT_TAGS } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'
import ReelCard from '../components/ReelCard.jsx'
import { Spinner } from '../components/ui.jsx'

export default function Guide () {
  const { demoMode, scenario, setDropOpen, setJoinOpen, member } = useApp()
  const [reels, setReels] = useState(null)
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('All')
  const [onlyLive, setOnlyLive] = useState(false)

  useEffect(() => {
    let alive = true
    const load = () => Api.reels().then(r => alive && (setReels(r.reels), setError(null))).catch(e => alive && setError(e.message))
    load()
    const t = setInterval(load, 20_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  const rows = useMemo(() => (reels || []).map(r => {
    const jukebox = r.jukeboxSlot === 'mirror' || (demoMode && r.jukeboxSlot === 'simulated')
    const boxes = demoMode ? demoBoxes(r, scenario) : r.signal.liveBoxes
    return { reel: r, boxes, jukebox }
  }).filter(x => (filter === 'All' || x.reel.formatTag === filter) && (!onlyLive || x.boxes > 0 || x.jukebox)), [reels, demoMode, scenario, filter, onlyLive])

  const live = rows.filter(r => r.boxes > 0).length

  return (
    <div className="space-y-6">
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div className="absolute inset-0 opacity-[0.07]" style={{ background: 'repeating-linear-gradient(to bottom, #fff 0 1px, transparent 1px 4px)' }} />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-amber">Now broadcasting · Channel 3</p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">The Broadcast Guide</h1>
            <p className="mt-2 max-w-xl text-ink-dim">
              Home movies, camcorder tapes and MiniDV reels, streamed straight from members' browsers.
              The more Live Boxes spinning a reel, the stronger the signal.
            </p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="font-mono text-sm text-ink-dim"><span className="text-signal-good">{live}</span> reels on air · <span className="text-ink">{rows.length}</span> listed</div>
            <button className="btn-amber" onClick={() => (member ? setDropOpen(true) : setJoinOpen(true))}>⏏ Drop a Reel</button>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {['All', ...FORMAT_TAGS].map(t => (
          <button key={t} onClick={() => setFilter(t)}
            className={`rounded-full border px-3 py-1 font-mono text-xs transition ${filter === t ? 'border-amber bg-amber/10 text-amber' : 'border-line text-ink-dim hover:text-ink'}`}>
            {t}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 font-mono text-xs text-ink-dim">
          <input type="checkbox" checked={onlyLive} onChange={e => setOnlyLive(e.target.checked)} className="accent-amber" />
          Hide Off-Air
        </label>
      </div>

      {error && <div className="card border-onair/40 p-4 text-sm text-onair">Technical difficulties: {error}</div>}
      {!reels && !error && <div className="flex items-center gap-2 text-ink-dim"><Spinner /> Warming up the tubes…</div>}
      {reels && rows.length === 0 && (
        <div className="card p-10 text-center text-ink-dim">Nothing on this channel. Try another format, or drop the first reel.</div>
      )}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {rows.map(({ reel, boxes, jukebox }) => <ReelCard key={reel.id} reel={reel} boxes={boxes} jukebox={jukebox} />)}
      </div>
    </div>
  )
}
