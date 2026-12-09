import { Link, NavLink } from 'react-router'
import { useApp } from '../state/AppState.jsx'
import { NETWORK_INFO } from '../lib/networkCheck.js'
import { SCENARIOS } from '../lib/demo.js'
import { Toggle, toneClass } from './ui.jsx'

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

function NetworkChip () {
  const { network } = useApp()
  const info = NETWORK_INFO[network.kind] || NETWORK_INFO.error
  const tone = { home: 'good', cafe: 'amber', locked: 'cyan', checking: 'dim', error: 'off' }[network.kind]
  return (
    <Link to="/signal-check" className={`chip ${toneClass(tone)} hover:brightness-125`} title={info.blurb}>
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${network.kind === 'checking' ? 'animate-blink' : ''}`} />
      {info.label}{network.simulated ? ' · SIM' : ''}
    </Link>
  )
}

export default function Header () {
  const { demoMode, setDemoMode, scenario, setScenario, member, setDropOpen, setJoinOpen, boxes, spinRequests } = useApp()
  const spinning = boxes.length
  const navCls = ({ isActive }) => `rounded-md px-3 py-1.5 text-sm font-medium transition ${isActive ? 'bg-slate-raised text-ink' : 'text-ink-dim hover:text-ink'}`
  const pending = spinRequests.reduce((n, r) => n + r.requests, 0)

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-obsidian/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1">
          <NavLink to="/" end className={navCls}>Broadcast Guide</NavLink>
          <NavLink to="/signal-check" className={navCls}>Signal Check</NavLink>
        </nav>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <NetworkChip />
          <div className="flex items-center gap-2 rounded-lg border border-line bg-slate-card px-2.5 py-1">
            <Toggle id="demo-toggle" size="sm" tone="cyan" checked={demoMode} onChange={setDemoMode} />
            <span className="font-mono text-[11px] uppercase tracking-wider text-ink-dim">Demo Signal</span>
            {demoMode && (
              <select
                aria-label="Simulated network"
                value={scenario}
                onChange={e => setScenario(e.target.value)}
                className="rounded border border-line bg-obsidian px-1.5 py-0.5 font-mono text-[11px] text-cyan"
              >
                {Object.entries(SCENARIOS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
              </select>
            )}
          </div>
          {spinning > 0 && (
            <span className="chip border-amber/40 bg-amber/10 text-amber" title="Reels loaded in this tab and sharing chunks">
              <span className="inline-block animate-reel">◎</span> {spinning} spinning
            </span>
          )}
          <button className="btn-amber" onClick={() => (member ? setDropOpen(true) : setJoinOpen(true))}>
            <span aria-hidden>⏏</span> Drop a Reel
          </button>
          {member
            ? (
              <Link to={`/member/${member.handle}`} className="relative flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-sm hover:border-ink-faint">
                <span className="grid h-6 w-6 place-items-center rounded bg-cyan/15 font-mono text-xs font-bold text-cyan">{member.handle[0].toUpperCase()}</span>
                <span className="hidden sm:inline">@{member.handle}</span>
                {pending > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-onair px-1 font-mono text-[10px] font-bold text-white">{pending}</span>}
              </Link>
              )
            : <button className="btn-ghost" onClick={() => setJoinOpen(true)}>Get a Member Card</button>}
        </div>
      </div>
      {demoMode && (
        <div className="border-t border-cyan/20 bg-cyan/5 px-4 py-1 text-center font-mono text-[11px] text-cyan">
          DEMO / SIMULATED SIGNAL MODE · {SCENARIOS[scenario]?.label.toUpperCase()} · {SCENARIOS[scenario]?.blurb} Turn it off to use real decks.
        </div>
      )}
    </header>
  )
}
