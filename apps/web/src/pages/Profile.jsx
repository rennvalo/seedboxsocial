import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Api } from '../lib/api.js'
import { respin } from '../lib/p2p.js'
import { formatBytes, formatDuration, timeAgo } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'
import { Thumb, TagChip } from '../components/ReelCard.jsx'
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
  const doRespin = async file => {
    setBusy(true)
    try {
      await respin(reel, file)
      await Api.ackSpinRequests(reel.id).catch(() => {})
      notify('Tape loaded. The reel is spinning again.')
      onChanged?.()
    } catch (err) {
      notify(err.message, { ms: 7000 })
    } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!confirm(`Pull "${reel.title}" off the air? Viewers will no longer find it in the guide.`)) return
    await Api.deleteReel(reel.id)
    onChanged?.()
  }
  return (
    <div className="card flex gap-3 p-3">
      <button onClick={() => navigate(`/watch/${reel.slug}`)} className="aspect-video w-36 shrink-0 overflow-hidden rounded-md bg-black"><Thumb reel={reel} /></button>
      <div className="min-w-0 flex-1">
        <Link to={`/watch/${reel.slug}`} className="line-clamp-1 font-semibold hover:text-amber">{reel.title}</Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-dim">
          <TagChip tag={reel.formatTag} />
          <span className="font-mono">{formatDuration(reel.durationSec)} · {timeAgo(reel.createdAt)}</span>
          <span className={`font-mono ${reel.signal.liveBoxes ? 'text-signal-good' : 'text-onair'}`}>{reel.signal.liveBoxes ? `${reel.signal.liveBoxes} Live Boxes` : 'Off-Air'}</span>
          {reel.jukeboxSlot !== 'none' && <span className="font-mono text-cyan">♫ Jukebox</span>}
        </div>
        {self && !reel.isDemo && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? <Spinner /> : '◎'} {reel.signal.creatorOnline ? 'Re-load tape' : 'Spin Up (load the tape)'}
            </button>
            <button className="btn-ghost px-2.5 py-1 text-xs text-onair" onClick={remove}>Pull off air</button>
            <input ref={input} type="file" accept="video/mp4,.mp4,.m4v" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) doRespin(f); e.target.value = '' }} />
          </div>
        )}
      </div>
    </div>
  )
}

export default function Profile () {
  const { handle } = useParams()
  const { member: me, spinRequests, refreshMe, signOut } = useApp()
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
            <div className="font-mono text-sm text-ink-dim">@{m.handle} · member since {new Date(m.memberSince).toLocaleDateString()}</div>
            {self && <button onClick={signOut} className="mt-2 text-xs text-ink-faint underline hover:text-ink">Sign out of this browser</button>}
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
          <ol className="mt-4 space-y-1.5">
            {LADDER.map(b => (
              <li key={b.id} className={`flex items-center justify-between rounded px-2 py-1 text-xs ${b.id === m.badge.id ? 'bg-amber/10 text-amber' : 'text-ink-dim'}`}>
                <span>{b.id === m.badge.id ? '▶ ' : ''}{b.name}</span><span className="font-mono">{b.range}</span>
              </li>
            ))}
          </ol>
        </div>
      </aside>

      <section className="space-y-4">
        {self && spinRequests.length > 0 && (
          <div className="card border-amber/40 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-xs uppercase tracking-widest text-amber">☎ Your phone is ringing</h2>
              <button className="text-xs text-ink-dim underline" onClick={async () => { await Api.ackSpinRequests(); refreshMe() }}>Dismiss all</button>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {spinRequests.map(r => (
                <li key={r.reel_id}>
                  <b className="text-ink">{r.requests}</b> {r.requests === 1 ? 'viewer' : 'viewers'} hit Dead Air on <Link className="text-cyan hover:underline" to={`/watch/${r.slug}`}>{r.title}</Link> · {timeAgo(r.latest)}. Load the tape below to spin it up.
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-end justify-between">
          <h2 className="text-lg font-bold">Reels by @{m.handle}</h2>
          <span className="font-mono text-xs text-ink-faint">{data.reels.length} on file</span>
        </div>
        {data.reels.length === 0 && <div className="card p-8 text-center text-ink-dim">No reels yet. The VCR is blinking 12:00.</div>}
        <div className="space-y-3">
          {data.reels.map(r => <ReelRow key={r.id} reel={r} self={self} onChanged={() => { load(); refreshMe() }} />)}
        </div>
      </section>
    </div>
  )
}
