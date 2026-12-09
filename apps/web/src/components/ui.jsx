import { useEffect } from 'react'
import { ROUTE_INFO } from '../lib/format.js'

export function Toggle ({ checked, onChange, label, hint, tone = 'amber', size = 'md', id }) {
  const on = tone === 'cyan' ? 'bg-cyan' : 'bg-amber'
  const dims = size === 'sm' ? 'h-5 w-9' : 'h-6 w-11'
  const knob = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'
  return (
    <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-2.5 select-none">
      <span className="relative inline-flex">
        <input id={id} type="checkbox" className="peer sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
        <span className={`${dims} rounded-full border transition peer-focus-visible:ring-2 peer-focus-visible:ring-cyan ${checked ? `${on} border-transparent` : 'border-line bg-obsidian'}`} />
        <span className={`absolute left-0.5 top-0.5 ${knob} rounded-full bg-ink shadow transition ${checked ? (size === 'sm' ? 'translate-x-4' : 'translate-x-5') : ''}`} />
      </span>
      {(label || hint) && (
        <span className="leading-tight">
          {label && <span className="block text-sm font-medium text-ink">{label}</span>}
          {hint && <span className="block text-xs text-ink-dim">{hint}</span>}
        </span>
      )}
    </label>
  )
}

const TONES = {
  good: 'border-signal-good/40 text-signal-good bg-signal-good/10',
  amber: 'border-amber/40 text-amber bg-amber/10',
  cyan: 'border-cyan/40 text-cyan bg-cyan/10',
  off: 'border-onair/40 text-onair bg-onair/10',
  dim: 'border-line text-ink-dim bg-obsidian'
}
export const toneClass = tone => TONES[tone] || TONES.dim

/** Bars-style signal meter (0-4). */
export function SignalMeter ({ level = 0, tone = 'good' }) {
  const color = { good: 'bg-signal-good', amber: 'bg-amber', cyan: 'bg-cyan', off: 'bg-onair' }[tone] || 'bg-ink-dim'
  return (
    <span className="inline-flex items-end gap-[2px]" aria-label={`signal level ${level} of 4`}>
      {[1, 2, 3, 4].map(i => (
        <span key={i} className={`w-[3px] rounded-sm ${i <= level ? color : 'bg-line'}`} style={{ height: 3 + i * 3 }} />
      ))}
    </span>
  )
}

export function RouteBadge ({ route, size = 'md', pulse = true }) {
  const info = ROUTE_INFO[route] || ROUTE_INFO.unknown
  const icon = { 'home-p2p': '⇄', 'cafe-relay': '⛨', 'jukebox-https': '♫', 'dead-air': '▦', unknown: '◌' }[route] || '◌'
  return (
    <span data-testid="route-badge" data-route={route} className={`chip ${toneClass(info.tone)} ${size === 'lg' ? 'px-3 py-1 text-xs' : ''}`} title={info.detail}>
      {pulse && route !== 'dead-air' && route !== 'unknown' && (
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
        </span>
      )}
      <span aria-hidden>{icon}</span>
      {size === 'lg' ? info.label : info.short}
    </span>
  )
}

export function Modal ({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:p-8" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.() }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${wide ? 'max-w-3xl' : 'max-w-md'} shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-amber glow-amber">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-ink-dim hover:text-ink" aria-label="Close">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Stat ({ label, value, tone }) {
  return (
    <div className="min-w-0">
      <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">{label}</div>
      <div className={`truncate font-mono text-sm font-medium ${tone === 'amber' ? 'text-amber' : tone === 'cyan' ? 'text-cyan' : 'text-ink'}`}>{value}</div>
    </div>
  )
}

export function Spinner ({ className = '' }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />
}
