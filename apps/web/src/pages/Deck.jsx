import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Api } from '../lib/api.js'
import { formatDuration, timeAgo } from '../lib/format.js'
import { createTestPatternStream, makeTelemetrySim } from '../lib/demo.js'
import { boxStats, canStream, getBox, mainFile, release, tuneIn } from '../lib/p2p.js'
import { useApp } from '../state/AppState.jsx'
import CrtPlayer from '../components/CrtPlayer.jsx'
import TelemetryBar from '../components/TelemetryBar.jsx'
import DeadAir from '../components/DeadAir.jsx'
import { Spinner } from '../components/ui.jsx'

const DEAD_AIR_AFTER_MS = 9000

function Tuning ({ text }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-black">
      <div className="absolute inset-0 opacity-30" style={{ background: 'repeating-radial-gradient(circle at 30% 40%, #222 0 1px, #000 1px 3px)' }} />
      <div className="relative text-center font-mono">
        <div className="text-2xl font-bold tracking-[0.3em] text-amber glow-amber">TUNING IN<span className="animate-blink">_</span></div>
        <div className="mt-2 text-xs text-ink-dim">{text}</div>
      </div>
    </div>
  )
}

/** "Save video": hands the already-loaded file to the device. Nothing is downloaded again. */
function SaveButton ({ reel, stats }) {
  const [busy, setBusy] = useState(false)
  const done = !!stats?.done
  const pct = Math.round((stats?.progress || 0) * 100)
  const save = async () => {
    const file = mainFile(getBox(reel.id)?.torrent || {})
    if (!file) return
    setBusy(true)
    try {
      const blob = await file.blob()
      const base = (reel.title || 'video').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'video'
      const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4').toLowerCase()
      const out = new File([blob], base + ext, { type: 'video/mp4' })
      // Phones: the share sheet offers "Save Video" straight to Photos.
      const touch = matchMedia('(pointer: coarse)').matches
      if (touch && navigator.canShare?.({ files: [out] })) {
        try { await navigator.share({ files: [out] }); return } catch (err) { if (err?.name === 'AbortError') return }
      }
      const url = URL.createObjectURL(out)
      const a = Object.assign(document.createElement('a'), { href: url, download: out.name })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button className="btn-ghost shrink-0" onClick={save} disabled={!done || busy} data-testid="save-video"
      title={done ? 'Save this video to your device' : 'Available once the whole video has loaded'}>
      {busy ? 'Saving…' : done ? '⤓ Save video' : `⤓ Save video (${pct}% loaded)`}
    </button>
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
    setState(s => ({ ...s, phase: 'tuning', deadAir: false, note: 'Finding people who have this video…' }))

    const attach = async (torrent) => {
      if (attached || cancelled) return
      const file = mainFile(torrent)
      if (!file || !videoRef.current) return
      attached = true
      if (canStream()) {
        file.streamTo(videoRef.current)
        setState(s => ({ ...s, phase: 'playing', start: Date.now() }))
      } else {
        setState(s => ({ ...s, phase: 'buffering', note: "Loading the whole video first (this browser can't play it while it loads)…" }))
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
            note: !torrent.ready ? 'Waiting for someone who has this video…' : 'Loading…'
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
  const { demoMode, scenario, notify } = useApp()
  const videoRef = useRef(null)
  const [reel, setReel] = useState(null)
  const [error, setError] = useState(null)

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
  const [live] = useLiveDeck(stableReel, videoRef, !demoMode)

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
    overlay = <DeadAir reel={reel} demo={demoMode} note={simulatedJukeboxOnly ? 'This video only plays in demo mode.' : undefined} />
  } else if (!demoMode && live.phase !== 'playing') {
    overlay = <Tuning text={live.note || 'Tuning…'} />
  }

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/watch/${reel.slug}`); notify('Link copied. Send it to anyone!') } catch {}
  }

  return (
    <div className="mx-auto max-w-4xl">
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
          simulated={demoMode}
          isCreator={!demoMode && live.isCreator}
          playing={demoMode ? !deadAir : live.phase === 'playing'}
        />

        <section className="mt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 text-2xl font-bold tracking-tight sm:text-3xl">{reel.title}</h1>
            <div className="flex shrink-0 flex-wrap gap-2">
              {!demoMode && reel.allowSave !== false && !deadAir && <SaveButton reel={reel} stats={stats} />}
              <button className="btn-ghost shrink-0" onClick={copyLink}>⧉ Copy link</button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-dim">
            <span>Shared by</span>
            <Link to={`/member/${reel.creator.handle}`} className="text-cyan hover:underline">{reel.creator.displayName || `@${reel.creator.handle}`}</Link>
            <span>·</span>
            <span>{timeAgo(reel.createdAt)}</span>
            {reel.durationSec && <><span>·</span><span>{formatDuration(reel.durationSec)}</span></>}
            {reel.isDemo && <span className="chip border-line text-ink-faint">Demo listing</span>}
          </div>
          {reel.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-ink">{reel.description}</p>}
        </section>
      </div>
    </div>
  )
}

function useStable (reel) {
  const ref = useRef(null)
  if (!reel) { ref.current = null; return null }
  if (!ref.current || ref.current.id !== reel.id) ref.current = reel
  return ref.current
}
