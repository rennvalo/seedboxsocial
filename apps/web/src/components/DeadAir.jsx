import { useEffect, useState } from 'react'
import { Api } from '../lib/api.js'
import { Spinner } from './ui.jsx'

// SMPTE EG 1-1990 color bars: 7 bars (75%), castellations, then -I / white / +Q / black / PLUGE / black.
const TOP = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']
const MID = ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0']
const BOTTOM = [
  ['#00214c', 5 / 28], ['#ffffff', 5 / 28], ['#32006a', 5 / 28], ['#131313', 5 / 28],
  ['#090909', 1 / 21], ['#131313', 1 / 21], ['#1d1d1d', 1 / 21], ['#131313', 1 / 7]
]

export function SmpteBars () {
  return (
    <div className="smpte" aria-hidden>
      <div className="smpte-row">{TOP.map((c, i) => <span key={i} style={{ background: c, flex: 1 }} />)}</div>
      <div className="smpte-row">{MID.map((c, i) => <span key={i} style={{ background: c, flex: 1 }} />)}</div>
      <div className="smpte-row">{BOTTOM.map(([c, w], i) => <span key={i} style={{ background: c, flex: w }} />)}</div>
    </div>
  )
}

/**
 * Shown when nobody who has the video is online. The creator is pinged
 * automatically (once per visit), and playback starts by itself as soon as
 * someone with the video comes back, so there is nothing to click.
 */
export default function DeadAir ({ reel, demo, note }) {
  const name = reel.creator.displayName || `@${reel.creator.handle}`
  const [pinged, setPinged] = useState(false)
  useEffect(() => {
    let alive = true
    const go = demo ? new Promise(r => setTimeout(r, 700)) : Api.pingCreator(reel.id).catch(() => null)
    go.then(() => alive && setPinged(true))
    return () => { alive = false }
  }, [reel.id, demo])
  return (
    <div className="absolute inset-0">
      <SmpteBars />
      <div className="absolute inset-0 grid place-items-center p-4">
        <div className="max-w-md rounded-lg border-2 border-white/80 bg-black/85 p-5 text-center shadow-2xl">
          <div className="font-mono text-xs uppercase tracking-[0.35em] text-onair">● Dead Air</div>
          <h3 className="mt-2 font-mono text-lg font-bold uppercase text-white">Technical Difficulties</h3>
          <p className="mt-1 text-sm text-ink">Nobody has this reel loaded in their SeedBox right now.</p>
          <p className="mt-2 text-xs text-ink-dim">{note || 'This video plays from the computer of whoever shared it, and that computer is offline.'}</p>
          <p className="mt-3 flex items-center justify-center gap-2 font-mono text-xs text-cyan" data-testid="creator-pinged">
            {pinged ? `☎ We let ${name} know you want to watch.` : <><Spinner /> Letting {name} know…</>}
          </p>
          <p className="mt-1 text-xs text-ink-faint">Leave this page open: it starts playing by itself when the video is back.</p>
        </div>
      </div>
    </div>
  )
}
