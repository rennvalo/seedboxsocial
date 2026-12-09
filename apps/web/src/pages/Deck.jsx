import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Api } from '../lib/api.js'
import { formatBytes, formatDuration, timeAgo } from '../lib/format.js'
import { createTestPatternStream, demoBoxes, makeTelemetrySim, SCENARIOS } from '../lib/demo.js'
import { NETWORK_INFO } from '../lib/networkCheck.js'
import { boxStats, canStream, getBox, mainFile, release, setKeepSpinning, tuneIn } from '../lib/p2p.js'
import { useApp } from '../state/AppState.jsx'
import CrtPlayer from '../components/CrtPlayer.jsx'
import TelemetryBar from '../components/TelemetryBar.jsx'
import DeadAir from '../components/DeadAir.jsx'
import { TagChip } from '../components/ReelCard.jsx'
import { Spinner } from '../components/ui.jsx'

const DEAD_AIR_AFTER_MS = 9000

function Tuning ({ text }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-black">
      <div className="absolute inset-0 opacity-30" style={{ background: 'repeating-radial-gradient(circle at 30% 40%, #222 0 1px, #000 1px 3px)' }} />
      <div className="relative text-center font-mono">
        <div className="text-2xl font-bold tracking-[0.3em] text-amber glow-amber">TUNING<span className="animate-blink">_</span></div>
        <div className="mt-2 text-xs text-ink-dim">{text}</div>
      </div>
    </div>
  )
}

/** Simulated deck: generated test-card broadcast + random-walk telemetry. */
function useDemoDeck (reel, scenario, videoRef, enabled) {
  const [state, setState] = useState({ route: 'unknown', stats: null, deadAir: false, start: 0 })
  useEffect(() => {
    if (!enabled || !reel) return
    const sim = makeTelemetrySim(reel, scenario)
    const dead = sim.route === 'dead-air'
    let pattern = null
    if (!dead) {
      pattern = createTestPatternStream(reel.title)
      if (videoRef.current) videoRef.current.srcObject = pattern.stream
    }
    setState({ route: sim.route, stats: sim.tick(), deadAir: dead, start: dead ? 0 : Date.now() })
    const t = setInterval(() => setState(s => ({ ...s, stats: sim.tick() })), 1000)
    return () => {
      clearInterval(t)
      pattern?.stop()
      if (videoRef.current) videoRef.current.srcObject = null
    }
  }, [enabled, reel, scenario, videoRef])
  return state
}

/** Real deck: load the reel into the P2P engine and stream it into <video>. */
function useLiveDeck (reel, videoRef, enabled) {
  const [state, setState] = useState({ phase: 'idle', route: 'unknown', detail: null, stats: null, deadAir: false, note: null, start: 0, keepSpinning: false, isCreator: false })
  useEffect(() => {
    if (!enabled || !reel) return
    let cancelled = false
    let objectUrl = null
    let attached = false
    const t0 = Date.now()
    let timer = null
    setState(s => ({ ...s, phase: 'tuning', deadAir: false, note: 'Asking the signal server who has this reel…' }))

    const attach = async (torrent) => {
      if (attached || cancelled) return
      const file = mainFile(torrent)
      if (!file || !videoRef.current) return
      attached = true
      if (canStream()) {
        file.streamTo(videoRef.current)
        setState(s => ({ ...s, phase: 'playing', start: Date.now() }))
      } else {
        setState(s => ({ ...s, phase: 'buffering', note: 'This browser cannot stream progressively; loading the full reel first…' }))
        const blob = await file.blob()
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        videoRef.current.src = objectUrl
        setState(s => ({ ...s, phase: 'playing', start: Date.now() }))
      }
    }

    ;(async () => {
      try {
        const box = await tuneIn(reel)
        if (cancelled) return
        const torrent = box.torrent
        setState(s => ({ ...s, keepSpinning: box.keepSpinning, isCreator: box.role === 'creator' }))
        if (torrent.ready) attach(torrent)
        else torrent.once('ready', () => attach(torrent))

        timer = setInterval(() => {
          const st = boxStats(reel.id)
          if (!st) return
          const b = getBox(reel.id)
          const webSeeds = b?.routeDetail?.webSeeds || (torrent.wires || []).filter(w => w.type === 'webSeed').length
          const elapsed = Date.now() - t0
          const nobody = st.peers === 0 && webSeeds === 0 && !st.done && st.downloaded === 0
          const dead = nobody && elapsed > DEAD_AIR_AFTER_MS
          setState(s => ({
            ...s,
            stats: st,
            route: dead ? 'dead-air' : (b?.route || (st.peers || webSeeds ? s.route : 'unknown')),
            detail: b?.routeDetail || null,
            deadAir: dead,
            keepSpinning: b?.keepSpinning ?? s.keepSpinning,
            note: !torrent.ready ? 'Waiting for a Live Box to send the tape label…' : 'Pulling chunks…'
          }))
        }, 1000)
      } catch (err) {
        if (!cancelled) setState(s => ({ ...s, phase: 'error', note: err.message }))
      }
    })()

    return () => {
      cancelled = true
      clearInterval(timer)
      if (videoRef.current) { videoRef.current.pause(); videoRef.current.removeAttribute('src'); videoRef.current.load() }
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      release(reel.id)
    }
  }, [enabled, reel?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return [state, setState]
}

export default function Deck () {
  const { slug } = useParams()
  const { demoMode, scenario, network, notify } = useApp()
  const videoRef = useRef(null)
  const [reel, setReel] = useState(null)
  const [error, setError] = useState(null)
  const [demoKeep, setDemoKeep] = useState(false)

  useEffect(() => {
    let alive = true
    setReel(null); setError(null)
    Api.reel(slug).then(r => alive && setReel(r.reel)).catch(e => alive && setError(e.message))
    const t = setInterval(() => Api.reel(slug).then(r => alive && setReel(prev => prev && prev.id === r.reel.id ? { ...prev, signal: r.reel.signal } : r.reel)).catch(() => {}), 15_000)
    return () => { alive = false; clearInterval(t) }
  }, [slug])

  // Keep the reel object identity stable for the deck hooks (only re-run on id change).
  const stableReel = useStable(reel)
  const demo = useDemoDeck(stableReel, scenario, videoRef, demoMode)
  const [live, setLive] = useLiveDeck(stableReel, videoRef, !demoMode)

  if (error) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        <div className="font-mono text-amber">CHANNEL NOT FOUND</div>
        <p className="mt-2 text-ink-dim">{error}</p>
        <Link to="/" className="btn-ghost mt-4">Back to the Guide</Link>
      </div>
    )
  }
  if (!reel) return <div className="flex items-center gap-2 text-ink-dim"><Spinner /> Rewinding…</div>

  const route = demoMode ? demo.route : live.route
  const stats = demoMode ? demo.stats : live.stats
  const deadAir = demoMode ? demo.deadAir : live.deadAir
  const simulatedJukeboxOnly = !demoMode && reel.jukeboxSlot === 'simulated'

  let overlay = null
  if (deadAir) {
    overlay = <DeadAir reel={reel} demo={demoMode} note={simulatedJukeboxOnly ? 'This reel has a simulated Jukebox slot, which only broadcasts in Demo Signal mode.' : undefined} />
  } else if (!demoMode && live.phase !== 'playing') {
    overlay = <Tuning text={live.note || 'Tuning…'} />
  }

  const keep = demoMode ? demoKeep : live.keepSpinning
  const onKeep = v => {
    if (demoMode) { setDemoKeep(v); notify(v ? 'Box will keep spinning (simulated).' : 'Box will stop when you leave.'); return }
    setKeepSpinning(reel.id, v)
    setLive(s => ({ ...s, keepSpinning: v }))
    notify(v ? 'Spinning the Reel: this tab keeps sharing chunks after you leave the page.' : 'Box will stop spinning when you leave.')
  }

  const boxCount = demoMode ? demoBoxes(reel, scenario) : reel.signal.liveBoxes
  const netInfo = NETWORK_INFO[network.kind] || NETWORK_INFO.error
  const jukeboxActive = reel.jukeboxSlot === 'mirror' || (demoMode && reel.jukeboxSlot === 'simulated')

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <CrtPlayer
          key={demoMode ? 'demo' : 'live'}
          videoRef={videoRef}
          overlay={overlay}
          controls={!deadAir}
          simDuration={demoMode && !deadAir ? reel.durationSec || 600 : undefined}
          autoStart={demoMode ? demo.start : live.phase === 'playing' ? live.start : 0}
          buffered={stats?.progress || 0}
          label={`CH ${reel.infoHash.slice(0, 2).toUpperCase()} · ${reel.formatTag.toUpperCase()}`}
        />
        <TelemetryBar
          route={route}
          detail={demoMode ? null : live.detail}
          stats={stats}
          keepSpinning={keep}
          onKeepSpinning={onKeep}
          simulated={demoMode}
          isCreator={!demoMode && live.isCreator}
        />

        <section className="mt-6">
          <div className="flex flex-wrap items-center gap-2">
            <TagChip tag={reel.formatTag} />
            {jukeboxActive && <span className="chip border-cyan/40 text-cyan">♫ 24/7 Jukebox Slot</span>}
            {reel.isDemo && <span className="chip border-line text-ink-faint">Demo listing</span>}
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">{reel.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-dim">
            <Link to={`/member/${reel.creator.handle}`} className="text-cyan hover:underline">@{reel.creator.handle}</Link>
            <span className="rounded border border-line px-1.5 font-mono text-[10px] uppercase">{reel.creator.badge.name}</span>
            <span>·</span>
            <span>{timeAgo(reel.createdAt)}</span>
            {reel.durationSec && <><span>·</span><span className="font-mono">{formatDuration(reel.durationSec)}</span></>}
            {reel.sizeBytes && <><span>·</span><span className="font-mono">{formatBytes(reel.sizeBytes)}</span></>}
          </div>
          {reel.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-ink">{reel.description}</p>}
        </section>
      </div>

      <aside className="space-y-4">
        <div className="card p-4">
          <h2 className="font-mono text-xs uppercase tracking-widest text-amber">Signal Report</h2>
          <dl className="mt-3 space-y-2 font-mono text-xs">
            <div className="flex justify-between"><dt className="text-ink-faint">Live Boxes</dt><dd className={boxCount ? 'text-signal-good' : 'text-onair'}>{boxCount ? `${boxCount} spinning` : '0 · Off-Air'}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Creator's box</dt><dd>{demoMode ? (boxCount ? 'online' : 'offline') : reel.signal.creatorOnline ? 'online' : 'offline'}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Jukebox</dt><dd className={jukeboxActive ? 'text-cyan' : 'text-ink-dim'}>{reel.jukeboxSlot === 'none' ? 'none' : reel.jukeboxSlot === 'mirror' ? 'HTTPS mirror' : 'simulated slot'}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Your Wi-Fi</dt><dd>{netInfo.label}{demoMode ? ` (${SCENARIOS[scenario]?.label})` : ''}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-faint">Reel ID</dt><dd className="truncate" title={reel.infoHash}>{reel.infoHash.slice(0, 16)}…</dd></div>
          </dl>
          <p className="mt-3 text-xs text-ink-dim">{netInfo.blurb}</p>
          <button
            className="btn-ghost mt-3 w-full text-xs"
            onClick={() => { navigator.clipboard?.writeText(reel.magnetUri); notify('Reel link copied. Paste it into any compatible player.') }}
          >
            ⧉ Copy reel link
          </button>
        </div>

        <div className="card p-4 text-xs text-ink-dim">
          <h2 className="mb-2 font-mono text-xs uppercase tracking-widest text-cyan">How this reel reaches you</h2>
          <ol className="space-y-2">
            <li><b className="text-ink">T1 · Home Direct P2P</b> — decks connect device to device over WebRTC.</li>
            <li><b className="text-ink">T2 · Cafe TLS Relay</b> — if the Wi-Fi blocks that, chunks tunnel through an encrypted relay on port 443.</li>
            <li><b className="text-ink">T3 · Jukebox HTTPS</b> — locked-down portal or nobody home? A 24/7 Jukebox mirror serves chunks like a normal web page.</li>
          </ol>
          <p className="mt-3">Shortcuts: <span className="font-mono text-ink">space</span> play · <span className="font-mono text-ink">t</span> tracking · <span className="font-mono text-ink">f</span> fullscreen</p>
        </div>
      </aside>
    </div>
  )
}

function useStable (reel) {
  const ref = useRef(null)
  if (!reel) { ref.current = null; return null }
  if (!ref.current || ref.current.id !== reel.id) ref.current = reel
  return ref.current
}
