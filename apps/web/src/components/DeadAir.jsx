import { useState } from 'react'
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

export default function DeadAir ({ reel, demo, note }) {
  const [state, setState] = useState({ busy: false, msg: null })
  const ping = async () => {
    setState({ busy: true, msg: null })
    if (demo) {
      await new Promise(r => setTimeout(r, 700))
      return setState({ busy: false, msg: `Pinged @${reel.creator.handle} (simulated). Somewhere, a pager beeps.` })
    }
    try {
      const r = await Api.pingCreator(reel.id)
      setState({ busy: false, msg: r.message })
    } catch (err) {
      setState({ busy: false, msg: err.message })
    }
  }
  return (
    <div className="absolute inset-0">
      <SmpteBars />
      <div className="absolute inset-0 grid place-items-center p-4">
        <div className="max-w-md rounded-lg border-2 border-white/80 bg-black/85 p-5 text-center shadow-2xl">
          <div className="font-mono text-xs uppercase tracking-[0.35em] text-onair">● Dead Air · Box Offline</div>
          <h3 className="mt-2 font-mono text-lg font-bold uppercase text-white">Technical Difficulties</h3>
          <p className="mt-1 text-sm text-ink">Nobody has this reel loaded in their SeedBox right now.</p>
          <p className="mt-1 text-xs text-ink-dim">{note || 'No Live Boxes answered and there is no 24/7 Jukebox Slot attached. Please stand by.'}</p>
          <button className="btn-amber mt-4" onClick={ping} disabled={state.busy}>
            {state.busy ? <Spinner /> : '☎'} Ping Creator to Spin Up
          </button>
          {state.msg && <p className="mt-3 font-mono text-xs text-cyan">{state.msg}</p>}
        </div>
      </div>
    </div>
  )
}
