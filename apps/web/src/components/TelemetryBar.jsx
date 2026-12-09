import { useEffect, useRef, useState } from 'react'
import { formatBytes, formatSpeed, ROUTE_INFO } from '../lib/format.js'
import { RouteBadge, Stat, Toggle } from './ui.jsx'

const TIERS = [
  { route: 'home-p2p', n: 1, label: 'Direct' },
  { route: 'cafe-relay', n: 2, label: 'Relay 443' },
  { route: 'jukebox-https', n: 3, label: 'HTTPS' }
]

/** Tiny rolling sparkline of download speed. */
function Spark ({ value }) {
  const [pts, setPts] = useState([])
  const last = useRef(value)
  last.current = value
  useEffect(() => {
    const t = setInterval(() => setPts(p => [...p.slice(-39), last.current]), 1000)
    return () => clearInterval(t)
  }, [])
  const max = Math.max(1, ...pts)
  const d = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i / 39) * 100},${22 - (v / max) * 20}`).join(' ')
  return (
    <svg viewBox="0 0 100 24" className="h-6 w-28" preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="#00E5FF" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function TelemetryBar ({ route, detail, stats, keepSpinning, onKeepSpinning, simulated, isCreator }) {
  const info = ROUTE_INFO[route] || ROUTE_INFO.unknown
  const s = stats || {}
  return (
    <div className="card @container mt-4 divide-y divide-line">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">Network Route</span>
        <RouteBadge route={route} size="lg" />
        <div className="flex items-center gap-1" aria-label="connection waterfall">
          {TIERS.map(t => (
            <span key={t.n} title={ROUTE_INFO[t.route].label}
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${route === t.route ? 'border-amber bg-amber/15 text-amber' : 'border-line text-ink-faint'}`}>
              T{t.n} {t.label}
            </span>
          ))}
        </div>
        <span className="text-xs text-ink-dim">{info.detail}</span>
        {simulated && <span className="chip ml-auto border-cyan/40 text-cyan">Simulated</span>}
      </div>

      <div className="grid grid-cols-2 gap-4 px-4 py-3 @lg:grid-cols-3 @5xl:grid-cols-6 @5xl:items-center">
        <Stat label="Live Boxes" value={`${s.peers || 0} connected${detail && (detail.direct || detail.relay) ? ` (${detail.direct || 0} direct / ${detail.relay || 0} relay)` : ''}`} tone="amber" />
        <div className="flex items-end gap-2">
          <Stat label="↓ Download" value={formatSpeed(s.downloadSpeed)} tone="cyan" />
          <Spark value={s.downloadSpeed || 0} />
        </div>
        <Stat label="↑ Upload" value={formatSpeed(s.uploadSpeed)} />
        <Stat label="Reel Loaded" value={`${Math.round((s.progress || 0) * 100)}% · ${formatBytes(s.downloaded || 0)}`} />
        <Stat label="Shared" value={formatBytes(s.uploaded || 0)} />
        <div className="col-span-2 @lg:col-span-3 @5xl:col-span-1">
          <Toggle
            id="keep-spinning"
            checked={keepSpinning}
            onChange={onKeepSpinning}
            label="Keep Box Spinning"
            hint={isCreator ? 'You are the primary box. Keep this tab open!' : 'Keep sharing chunks after you leave this page'}
          />
        </div>
      </div>
    </div>
  )
}
