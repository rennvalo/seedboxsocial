import { Link } from 'react-router'
import { useApp } from '../state/AppState.jsx'
import { SCENARIOS } from '../lib/demo.js'

export function Logo () {
  return (
    <Link to="/" className="group flex items-center gap-2.5" aria-label="SeedBoxSocial home">
      <svg viewBox="0 0 64 40" className="h-8 w-12" aria-hidden>
        <rect x="1.5" y="1.5" width="61" height="37" rx="6" fill="#141821" stroke="#FFB000" strokeWidth="3" />
        <rect x="12" y="25" width="40" height="9" rx="2" fill="#0B0D12" stroke="#242B3A" />
        {[20, 44].map(cx => (
          <g key={cx} className="origin-center animate-reel" style={{ transformOrigin: `${cx}px 17px`, transformBox: 'view-box' }}>
            <circle cx={cx} cy="17" r="7" fill="none" stroke="#00E5FF" strokeWidth="2.5" />
            <path d={`M${cx} 11 v12 M${cx - 6} 17 h12`} stroke="#00E5FF" strokeWidth="1.5" />
          </g>
        ))}
      </svg>
      <span className="text-lg font-extrabold tracking-tight">
        <span className="text-amber glow-amber">SeedBox</span><span className="text-cyan glow-cyan">Social</span>
      </span>
    </Link>
  )
}

export default function Header () {
  const { demoMode, setDemoMode, scenario, setScenario, member, setDropOpen, boxes } = useApp()
  const sharing = boxes.length

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-obsidian/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
        <Logo />
        <div className="ml-auto flex items-center gap-3">
          {sharing > 0 && (
            <span className="hidden items-center gap-1.5 text-xs text-ink-dim sm:flex" title="Videos this tab is helping to share. Keep the tab open to keep sharing.">
              <span className="h-2 w-2 animate-blink rounded-full bg-signal-good" />
              Sharing {sharing} {sharing === 1 ? 'video' : 'videos'}
            </span>
          )}
          <button className="btn-amber" onClick={() => setDropOpen(true)}>
            <span aria-hidden>＋</span> Share a video
          </button>
          {member && (
            <Link to={`/member/${member.handle}`} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-sm hover:border-ink-faint" title="Your videos">
              <span className="grid h-6 w-6 place-items-center rounded bg-cyan/15 font-mono text-xs font-bold text-cyan">{(member.displayName || member.handle)[0].toUpperCase()}</span>
              <span className="hidden sm:inline">My videos</span>
            </Link>
          )}
        </div>
      </div>
      {demoMode && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-cyan/20 bg-cyan/5 px-4 py-1 font-mono text-[11px] text-cyan">
          <span>DEMO MODE · simulated videos and connections ·</span>
          <select
            aria-label="Simulated network"
            value={scenario}
            onChange={e => setScenario(e.target.value)}
            className="rounded border border-line bg-obsidian px-1.5 py-0.5 text-[11px] text-cyan"
          >
            {Object.entries(SCENARIOS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
          <button className="underline hover:text-ink" onClick={() => setDemoMode(false)}>Exit demo</button>
        </div>
      )}
    </header>
  )
}
