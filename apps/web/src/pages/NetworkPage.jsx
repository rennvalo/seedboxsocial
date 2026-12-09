import { useApp } from '../state/AppState.jsx'
import { NETWORK_INFO } from '../lib/networkCheck.js'
import { RouteBadge, Spinner } from '../components/ui.jsx'

function Probe ({ name, desc, r }) {
  const state = !r ? 'pending' : r.skipped ? 'skipped' : r.ok ? 'ok' : 'fail'
  const tone = { ok: 'text-signal-good', fail: 'text-onair', skipped: 'text-ink-faint', pending: 'text-ink-dim' }[state]
  return (
    <div className="card flex items-start gap-4 p-4">
      <div className={`mt-0.5 font-mono text-lg ${tone}`}>{state === 'ok' ? '●' : state === 'fail' ? '✕' : state === 'skipped' ? '–' : <Spinner />}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-mono text-sm font-bold">{name}</h3>
          {r?.ms != null && <span className="font-mono text-xs text-ink-faint">{r.ms} ms</span>}
        </div>
        <p className="text-xs text-ink-dim">{desc}</p>
        {r && (
          <div className={`mt-1 font-mono text-xs ${tone}`}>
            {state === 'ok' && (r.publicAddress ? `public address ${r.publicAddress}${r.symmetricNat ? ' · symmetric NAT detected' : ''}` : r.relayProtocol ? `relay allocated over ${r.relayProtocol.toUpperCase()}` : 'reachable')}
            {state !== 'ok' && (r.note || 'unreachable')}
          </div>
        )}
      </div>
    </div>
  )
}

export default function NetworkPage () {
  const { realNetwork: net, recheckNetwork, demoMode } = useApp()
  const info = NETWORK_INFO[net.kind] || NETWORK_INFO.error
  const r = net.results
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-amber">Signal Check</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">How does your Wi-Fi look from here?</h1>
        <p className="mt-2 text-ink-dim">On load, SeedBoxSocial probes three things so the deck knows which route to use before you press play.</p>
      </div>

      <div className="card flex flex-wrap items-center gap-4 p-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">Verdict</div>
          <div className="text-xl font-bold">{info.label}</div>
          <p className="text-sm text-ink-dim">{info.blurb}</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <RouteBadge route={info.route} size="lg" />
          <button className="btn-ghost" onClick={recheckNetwork} disabled={net.kind === 'checking'}>{net.kind === 'checking' ? <Spinner /> : '↻'} Re-test</button>
        </div>
      </div>
      {demoMode && <p className="text-xs text-cyan">Demo Signal mode is on, so the header badge shows the simulated network. The results below are your real network.</p>}
      {net.error && <div className="card border-onair/40 p-4 text-sm text-onair">Could not reach /api/network-check: {net.error}</div>}

      <div className="grid gap-3">
        <Probe name="STUN · UDP reachability" desc="Learn our public address. Works → decks can usually connect directly (Tier 1, Home Direct P2P)." r={r?.stun} />
        <Probe name="TURN over TLS · TCP 443" desc="Allocate an encrypted relay on the same port as HTTPS. The lifeline on cafe, hotel and campus networks (Tier 2)." r={r?.turn443} />
        <Probe name="WSS signal socket" desc="The wss:// handshake channel decks use to find each other. If even this is blocked, only Jukebox HTTPS mirrors play (Tier 3)." r={r?.signal} />
      </div>

      {net.config && (
        <details className="card p-4 text-xs">
          <summary className="cursor-pointer font-mono text-ink-dim">Probe configuration</summary>
          <pre className="mt-3 overflow-x-auto font-mono text-[11px] text-ink-dim">{JSON.stringify({ signal: net.config.probes.signal, stun: net.config.probes.stun, turn443: net.config.probes.turn443, turnOther: net.config.probes.turnOther, relayConfigured: net.config.turnConfigured }, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
