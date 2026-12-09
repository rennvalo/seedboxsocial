import { Link } from 'react-router'
import { formatBytes, formatSpeed, ROUTE_INFO } from '../lib/format.js'
import { RouteBadge, Stat } from './ui.jsx'

/** One plain sentence about how the video is reaching you. */
function sentence ({ route, stats, isCreator, playing }) {
  const n = stats?.wires || stats?.peers || 0
  if (isCreator) return n ? `You're sharing this video with ${n} ${n === 1 ? 'person' : 'people'} right now.` : "You're sharing this video. Keep this tab open so people can watch."
  switch (route) {
    case 'home-p2p': return `Playing straight from ${n || 'other'} ${n === 1 ? "person's" : "people's"} computers. No server in the middle.`
    case 'cafe-relay': return 'This Wi-Fi blocks direct connections, so the video comes through our secure relay.'
    case 'jukebox-https': return 'Playing from the always-on copy.'
    case 'dead-air': return 'Nobody who has this video is online right now.'
    default: return playing || stats?.done ? 'Playing.' : 'Connecting…'
  }
}

/**
 * Under the player: a single status line, with the technical readout folded
 * away under "Connection details" for the curious.
 */
export default function TelemetryBar ({ route, detail, stats, simulated, isCreator, playing }) {
  const s = stats || {}
  const helping = !isCreator && (s.uploaded || 0) > 0
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="deck-status">
        <RouteBadge route={route} />
        <span className="text-ink">{sentence({ route, stats, isCreator, playing })}</span>
        {helping && <span className="text-xs text-signal-good">You're helping share it too.</span>}
        {simulated && <span className="chip border-cyan/40 text-cyan">Demo</span>}
      </div>
      <details className="text-xs text-ink-dim">
        <summary className="cursor-pointer select-none text-ink-faint hover:text-ink-dim">Connection details</summary>
        <div className="card mt-2 grid grid-cols-2 gap-4 p-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Route" value={(ROUTE_INFO[route] || ROUTE_INFO.unknown).label} tone="amber" />
          <Stat label="Live Boxes" value={`${s.peers || 0}${detail && (detail.direct || detail.relay) ? ` (${detail.direct || 0} direct / ${detail.relay || 0} relay)` : ''}`} />
          <Stat label="↓ Download" value={formatSpeed(s.downloadSpeed)} tone="cyan" />
          <Stat label="↑ Upload" value={formatSpeed(s.uploadSpeed)} />
          <Stat label="Loaded" value={`${Math.round((s.progress || 0) * 100)}% · ${formatBytes(s.downloaded || 0)}`} />
          <Stat label="Shared" value={formatBytes(s.uploaded || 0)} />
        </div>
        <p className="mt-2">Want to know how your Wi-Fi looks? <Link to="/signal-check" className="text-cyan underline">Run a signal check</Link>.</p>
      </details>
    </div>
  )
}
