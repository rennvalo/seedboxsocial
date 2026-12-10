import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Api } from '../lib/api.js'
import { getBox, respin } from '../lib/p2p.js'
import { fileFromHandle, forgetFile, recallFile } from '../lib/fileHandles.js'
import { dropCopy, loadCopy, saveCopy } from '../lib/reelCache.js'
import { formatBytes, formatDuration, timeAgo } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'
import { Thumb } from '../components/ReelCard.jsx'
import { Spinner } from '../components/ui.jsx'

const LADDER = [
  { id: 'signal-vampire', name: 'Signal Vampire', range: 'ratio < 0.5' },
  { id: 'basement-broadcaster', name: 'Basement Broadcaster', range: '0.5 – 1.5' },
  { id: 'neighborhood-jukebox', name: 'Neighborhood Jukebox', range: '1.5 – 4' },
  { id: 'public-access-legend', name: 'Public Access Legend', range: '4+' }
]

function RatioGauge ({ ratio }) {
  // 0 → 5 mapped onto a half-circle dial
  const r = ratio == null ? 5 : Math.min(5, ratio)
  const angle = -90 + (r / 5) * 180
  return (
    <svg viewBox="0 0 200 120" className="w-full max-w-[240px]" aria-label={`share ratio ${ratio ?? '∞'}`}>
      <defs>
        <linearGradient id="dial" x1="0" x2="1">
          <stop offset="0" stopColor="#FF3B5C" />
          <stop offset="0.3" stopColor="#FFB000" />
          <stop offset="0.8" stopColor="#3DFF9A" />
          <stop offset="1" stopColor="#00E5FF" />
        </linearGradient>
      </defs>
      <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke="#242B3A" strokeWidth="14" strokeLinecap="round" />
      <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke="url(#dial)" strokeWidth="6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4, 5].map(i => {
        const a = (-180 + (i / 5) * 180) * Math.PI / 180
        return <text key={i} x={100 + Math.cos(a) * 62} y={108 + Math.sin(a) * 62} fill="#64748B" fontSize="9" fontFamily="JetBrains Mono" textAnchor="middle">{i}</text>
      })}
      <g transform={`rotate(${angle} 100 105)`}>
        <line x1="100" y1="105" x2="100" y2="35" stroke="#FFB000" strokeWidth="3" strokeLinecap="round" />
      </g>
      <circle cx="100" cy="105" r="6" fill="#FFB000" />
    </svg>
  )
}

function ReelRow ({ reel, self, onChanged }) {
  const { notify } = useApp()
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const mine = !!getBox(reel.id)
  const onAir = mine || reel.signal.creatorOnline || reel.signal.liveBoxes > 0 || reel.jukeboxSlot === 'mirror'
  const doRespin = async file => {
    setBusy(true)
    try {
      await respin(reel, file)
      saveCopy(reel.infoHash, file)
      await Api.ackSpinRequests(reel.id).catch(() => {})
      notify('Back on the air!')
      onChanged?.()
    } catch (err) {
      notify(err.message, { ms: 7000 })
    } finally { setBusy(false) }
  }
  const putBack = async () => {
    // Use the remembered file if the browser allows; otherwise ask for it.
    const file = (await loadCopy(reel.infoHash, reel.fileName)) || (await fileFromHandle(await recallFile(reel.infoHash), { ask: true }))
    if (file) doRespin(file)
    else input.current?.click()
  }
  // No confirm() dialog: iPhone Safari can silently block it, which made
  // Remove do nothing. First tap arms the button, second tap removes.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(t)
  }, [armed])
  const remove = async () => {
    if (!armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    try {
      await Api.deleteReel(reel.id)
      forgetFile(reel.infoHash)
      dropCopy(reel.infoHash)
      notify(`Removed "${reel.title}".`)
      onChanged?.()
    } catch (err) {
      notify(`Couldn't remove it: ${err.message || err}`, { ms: 7000 })
    } finally { setBusy(false) }
  }
  return (
    <div className="card flex gap-3 p-3">
      <button onClick={() => navigate(`/watch/${reel.slug}`)} className="aspect-video w-36 shrink-0 overflow-hidden rounded-md bg-black"><Thumb reel={reel} className={onAir ? '' : 'grayscale opacity-60'} /></button>
      <div className="min-w-0 flex-1">
        <Link to={`/watch/${reel.slug}`} className="line-clamp-1 font-semibold hover:text-amber">{reel.title}</Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-dim">
          <span className={onAir ? 'text-signal-good' : 'text-ink-dim'}>{onAir ? '● On air' : '○ Offline'}</span>
          <span>{formatDuration(reel.durationSec)} · {timeAgo(reel.createdAt)}</span>
        </div>
        {self && !reel.isDemo && (
          <div className="mt-2 flex flex-wrap gap-2">
            {!mine && (
              <button className="btn-amber px-2.5 py-1 text-xs" disabled={busy} onClick={putBack}>
                {busy ? <Spinner /> : null} Put back online
              </button>
            )}
            <button type="button" data-testid="remove-reel" disabled={busy}
              className={`btn-ghost px-3 py-1.5 text-xs ${armed ? 'border-red-500 text-red-400' : 'text-ink-dim'}`}
              onClick={remove}>{armed ? 'Tap again to remove' : 'Remove'}</button>
            <input ref={input} type="file" accept="video/mp4,.mp4,.m4v" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) doRespin(f); e.target.value = '' }} />
          </div>
        )}
      </div>
    </div>
  )
}

export default function Profile () {
  const { handle } = useParams()
  const { member: me, refreshMe, boxes } = useApp()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    Api.member(handle).then(setData).catch(e => setError(e.message))
  }, [handle])
  useEffect(() => { setData(null); setError(null); load() }, [load])

  if (error) return <div className="card mx-auto max-w-lg p-8 text-center text-ink-dim">{error}</div>
  if (!data) return <div className="flex items-center gap-2 text-ink-dim"><Spinner /> Pulling the member file…</div>

  const m = data.member
  const self = me?.id === m.id
  const ratioText = m.shareRatio == null ? '∞' : m.shareRatio.toFixed(2)

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className="card overflow-hidden">
          <div className="h-16 bg-gradient-to-r from-amber/30 via-transparent to-cyan/30" />
          <div className="-mt-8 px-5 pb-5">
            <div className="grid h-16 w-16 place-items-center rounded-xl border-4 border-slate-card bg-obsidian font-mono text-2xl font-bold text-cyan">{m.handle[0].toUpperCase()}</div>
            <h1 className="mt-2 text-xl font-bold">{m.displayName}</h1>
            <div className="font-mono text-sm text-ink-dim">@{m.handle} · since {new Date(m.memberSince).toLocaleDateString()}</div>
          </div>
        </div>

        <div className="card p-5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">SeedBox Badge</div>
          <div className="mt-1 text-lg font-bold text-amber glow-amber">{m.badge.name}</div>
          <p className="text-sm text-ink-dim">{m.badge.blurb}</p>
          <div className="mt-4 flex flex-col items-center">
            <RatioGauge ratio={m.shareRatio} />
            <div className="-mt-2 font-mono text-2xl font-bold">{ratioText}</div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">Share Ratio</div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs">
            <div className="rounded border border-line p-2"><div className="text-ink-faint">↑ SHARED</div><div className="text-cyan">{formatBytes(m.bytesUp)}</div></div>
            <div className="rounded border border-line p-2"><div className="text-ink-faint">↓ RECEIVED</div><div className="text-amber">{formatBytes(m.bytesDown)}</div></div>
          </div>
          <p className="mt-3 text-center text-xs text-ink-faint" title={LADDER.map(b => `${b.name}: ${b.range}`).join('\n')}>Share more than you watch to climb the ranks.</p>
        </div>
      </aside>

      <section className="space-y-4">
        <div className="flex items-end justify-between">
          <h2 className="text-lg font-bold">{self ? 'My videos' : `Videos by ${m.displayName}`}</h2>
          <span className="font-mono text-xs text-ink-faint">{data.reels.length} shared</span>
        </div>
        {data.reels.length === 0 && <div className="card p-8 text-center text-ink-dim">No videos yet. The VCR is blinking 12:00.</div>}
        <div className="space-y-3" data-boxes={boxes.length}>
          {data.reels.map(r => <ReelRow key={r.id} reel={r} self={self} onChanged={() => { load(); refreshMe() }} />)}
        </div>
      </section>
    </div>
  )
}
