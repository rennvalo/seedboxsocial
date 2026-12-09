import { useCallback, useEffect, useRef, useState } from 'react'
import { formatDuration } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'

const TRACKING_QUIPS = [
  'Tracking adjusted. Picture is as good as it\'s gonna get.',
  'Auto-Adjust complete. Have you tried blowing on the tape?',
  'Head alignment nominal. Rabbit ears pointed north-north-west.',
  'Tracking locked. If it still looks fuzzy, that is just the 90s.'
]

/**
 * Custom dark-mode video player in a toggleable CRT bezel.
 * The parent owns the <video> source (stream worker URL, blob, or a demo
 * MediaStream). For demo streams pass `simDuration` and the player runs a
 * simulated tape clock so seeking still feels right.
 */
export default function CrtPlayer ({ videoRef, overlay, simDuration, onSimPlay, onSimPause, buffered = 0, label, autoStart = 0, controls = true }) {
  const { notify } = useApp()
  const wrapRef = useRef(null)
  const [crt, setCrt] = useState(() => localStorage.getItem('sbs.crt') !== 'off')
  const [scan, setScan] = useState(() => localStorage.getItem('sbs.scan') !== 'off')
  const [tracking, setTracking] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(simDuration || 0)
  const [volume, setVolume] = useState(0.8)
  const [muted, setMuted] = useState(true)
  const [showControls, setShowControls] = useState(true)
  const sim = !!simDuration
  const simClock = useRef({ base: 0, startedAt: null })

  useEffect(() => { localStorage.setItem('sbs.crt', crt ? 'on' : 'off') }, [crt])
  useEffect(() => { localStorage.setItem('sbs.scan', scan ? 'on' : 'off') }, [scan])

  // Wire up <video> events.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.volume = volume
    v.muted = muted
    const onTime = () => { if (!sim) setTime(v.currentTime) }
    const onDur = () => { if (!sim && Number.isFinite(v.duration)) setDuration(v.duration) }
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('durationchange', onDur)
    v.addEventListener('loadedmetadata', onDur)
    v.addEventListener('play', onPlay)
    v.addEventListener('pause', onPause)
    return () => {
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('durationchange', onDur)
      v.removeEventListener('loadedmetadata', onDur)
      v.removeEventListener('play', onPlay)
      v.removeEventListener('pause', onPause)
    }
  }, [videoRef, sim]) // eslint-disable-line react-hooks/exhaustive-deps

  // Simulated tape clock for demo broadcasts.
  useEffect(() => {
    if (!sim) return
    setDuration(simDuration)
    const t = setInterval(() => {
      const c = simClock.current
      if (c.startedAt == null) return
      const now = c.base + (performance.now() - c.startedAt) / 1000
      if (now >= simDuration) { c.base = 0; c.startedAt = performance.now() }
      setTime(Math.min(now, simDuration))
    }, 250)
    return () => clearInterval(t)
  }, [sim, simDuration])

  const play = useCallback(async () => {
    const v = videoRef.current
    if (!v) return
    try { await v.play() } catch {}
    if (sim) { simClock.current.startedAt = performance.now(); setPlaying(true); onSimPlay?.() }
  }, [videoRef, sim, onSimPlay])

  const pause = useCallback(() => {
    const v = videoRef.current
    v?.pause()
    if (sim) {
      const c = simClock.current
      if (c.startedAt != null) c.base += (performance.now() - c.startedAt) / 1000
      c.startedAt = null
      setPlaying(false)
      onSimPause?.()
    }
  }, [videoRef, sim, onSimPause])

  // autoStart is a counter: bump it to (re)start playback once a source is attached.
  useEffect(() => {
    if (!autoStart) return
    if (sim) simClock.current = { base: 0, startedAt: null }
    play()
  }, [autoStart]) // eslint-disable-line react-hooks/exhaustive-deps

  const seek = t => {
    if (sim) {
      simClock.current.base = t
      if (simClock.current.startedAt != null) simClock.current.startedAt = performance.now()
      setTime(t)
      return
    }
    const v = videoRef.current
    if (v && Number.isFinite(t)) v.currentTime = t
  }

  const setVol = val => {
    setVolume(val)
    const v = videoRef.current
    if (v) { v.volume = val; v.muted = val === 0; setMuted(val === 0) }
  }
  const toggleMute = () => {
    const v = videoRef.current
    if (v) { v.muted = !muted }
    setMuted(!muted)
  }

  const fullscreen = () => {
    const el = wrapRef.current
    if (!document.fullscreenElement) el?.requestFullscreen?.()
    else document.exitFullscreen?.()
  }

  const doTracking = () => {
    if (tracking) return
    setTracking(true)
    setTimeout(() => {
      setTracking(false)
      notify(TRACKING_QUIPS[Math.floor(Math.random() * TRACKING_QUIPS.length)])
    }, 1200)
  }

  // Auto-hide controls while playing.
  const hideTimer = useRef(null)
  const poke = () => {
    setShowControls(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setShowControls(false), 2800)
  }
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); playing ? pause() : play() }
      if (e.key === 'f') fullscreen()
      if (e.key === 'm') toggleMute()
      if (e.key === 't') doTracking()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const pct = duration ? (time / duration) * 100 : 0

  const screen = (
    <div
      className={`crt-screen ${crt ? 'crt-on' : 'rounded-xl'} aspect-video`}
      onMouseMove={poke}
      onMouseLeave={() => playing && setShowControls(false)}
    >
      <div className={`absolute inset-0 ${tracking ? 'animate-tracking' : ''}`}>
        <video
          ref={videoRef}
          className="h-full w-full bg-black object-contain"
          playsInline
          muted={muted}
          onClick={() => (playing ? pause() : play())}
          style={crt ? { filter: 'saturate(1.15) contrast(1.05)' } : undefined}
        />
      </div>
      {scan && <div className="scanlines" />}
      {tracking && <div className="tracking-noise" />}
      {overlay && <div className="absolute inset-0 z-[6]">{overlay}</div>}
      {label && (
        <div className="pointer-events-none absolute right-4 top-3 z-[7] font-mono text-xs font-bold tracking-wider text-white/80 drop-shadow">
          {label}
        </div>
      )}

      {/* controls */}
      <div className={`absolute inset-x-0 bottom-0 z-[8] bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pb-3 pt-10 transition-opacity ${!controls ? 'hidden' : showControls || !playing ? 'opacity-100' : 'opacity-0'}`}>
        <div className="relative mb-2 h-4">
          <div className="absolute inset-x-0 top-1.5 h-1 rounded bg-white/15" />
          <div className="absolute left-0 top-1.5 h-1 rounded bg-white/30" style={{ width: `${Math.min(100, buffered * 100)}%` }} />
          <div className="absolute left-0 top-1.5 h-1 rounded bg-amber shadow-[0_0_8px_#FFB000]" style={{ width: `${pct}%` }} />
          <input
            aria-label="Seek"
            type="range"
            className="seek absolute inset-0"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(time, duration || 0)}
            onChange={e => seek(Number(e.target.value))}
          />
        </div>
        <div className="flex items-center gap-3 font-mono text-xs text-ink">
          <button onClick={() => (playing ? pause() : play())} className="grid h-8 w-8 place-items-center rounded bg-white/10 hover:bg-amber hover:text-obsidian" aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <span className="tabular-nums">{formatDuration(time)} / {formatDuration(duration)}</span>
          <button onClick={toggleMute} className="ml-1 hover:text-amber" aria-label={muted ? 'Unmute' : 'Mute'}>{muted || volume === 0 ? '🔇' : '🔊'}</button>
          <input aria-label="Volume" type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={e => setVol(Number(e.target.value))} className="hidden w-20 accent-amber sm:block" />
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={doTracking} className={`rounded border px-2 py-1 uppercase tracking-wider ${tracking ? 'border-amber text-amber' : 'border-white/20 hover:border-amber hover:text-amber'}`} title="Tracking / Auto-Adjust (T)">
              {tracking ? 'Adjusting…' : 'Tracking'}
            </button>
            <button onClick={() => setScan(!scan)} className={`rounded border px-2 py-1 uppercase tracking-wider ${scan ? 'border-cyan text-cyan' : 'border-white/20 text-ink-dim'}`} title="Scanline overlay">
              Scan
            </button>
            <button onClick={() => setCrt(!crt)} className={`rounded border px-2 py-1 uppercase tracking-wider ${crt ? 'border-cyan text-cyan' : 'border-white/20 text-ink-dim'}`} title="CRT bezel">
              CRT
            </button>
            <button onClick={fullscreen} className="rounded border border-white/20 px-2 py-1 hover:border-ink" aria-label="Fullscreen">⛶</button>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    // Same tree shape whether or not the bezel is on, so the <video> never remounts.
    <div ref={wrapRef} className="bg-obsidian">
      <div className={crt ? 'crt-bezel' : 'relative'}>
        {screen}
        {crt && (
          <div className="absolute bottom-3.5 left-7 flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-faint">
            <span className={`h-2 w-2 rounded-full ${playing ? 'bg-signal-good shadow-[0_0_6px_#3DFF9A]' : 'bg-onair'}`} />
            SeedBox Deck · Model SBX-3000
          </div>
        )}
      </div>
    </div>
  )
}
