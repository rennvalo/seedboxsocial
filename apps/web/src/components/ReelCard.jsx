import { Link } from 'react-router'
import { formatBytes, formatDuration, hashString, signalLabel, timeAgo } from '../lib/format.js'
import { SignalMeter, toneClass } from './ui.jsx'

const TAG_STYLE = {
  'VHS Rip': 'border-amber/40 text-amber',
  MiniDV: 'border-cyan/40 text-cyan',
  Camcorder: 'border-[#C084FC]/40 text-[#C084FC]',
  'Home Movie': 'border-[#F472B6]/40 text-[#F472B6]'
}

export function TagChip ({ tag }) {
  return <span className={`chip bg-obsidian/80 ${TAG_STYLE[tag] || 'border-line text-ink-dim'}`}>{tag}</span>
}

/** Thumbnail, or a generated retro test card when the reel has none. */
export function Thumb ({ reel, className = '' }) {
  if (reel.thumb) return <img src={reel.thumb} alt="" className={`h-full w-full object-cover ${className}`} loading="lazy" />
  const h = hashString(reel.id || reel.title)
  const hue = h % 360
  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 16%), hsl(${(hue + 70) % 360} 60% 8%))` }}>
      <div className="absolute inset-x-0 bottom-0 flex h-1/4 opacity-70">
        {['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].map(c => <span key={c} className="flex-1" style={{ background: c }} />)}
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <span className="font-mono text-3xl font-bold text-white/15">CH {String((h % 97) + 2).padStart(2, '0')}</span>
      </div>
      <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(to bottom, transparent 0 2px, rgba(0,0,0,.25) 3px)' }} />
    </div>
  )
}

export default function ReelCard ({ reel, boxes, jukebox }) {
  const sig = signalLabel(boxes, jukebox)
  const offAir = boxes === 0 && !jukebox
  return (
    <Link to={`/watch/${reel.slug}`} className="group card overflow-hidden transition hover:-translate-y-0.5 hover:border-ink-faint hover:shadow-[0_12px_40px_-16px_rgba(0,229,255,0.35)]">
      <div className="relative aspect-video bg-black">
        <Thumb reel={reel} className={offAir ? 'grayscale opacity-60' : ''} />
        <div className="absolute left-2 top-2"><TagChip tag={reel.formatTag} /></div>
        {reel.durationSec && (
          <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-ink">{formatDuration(reel.durationSec)}</span>
        )}
        {offAir
          ? <span className="absolute right-2 top-2 chip border-onair/50 bg-black/70 text-onair">Off-Air</span>
          : <span className="absolute right-2 top-2 chip border-onair/50 bg-black/70 text-onair"><span className="h-1.5 w-1.5 animate-blink rounded-full bg-onair" />Live</span>}
      </div>
      <div className="space-y-2 p-3.5">
        <h3 className="line-clamp-2 font-semibold leading-snug text-ink group-hover:text-amber">{reel.title}</h3>
        <div className={`chip ${toneClass(sig.tone)}`}>
          <SignalMeter level={sig.level} tone={sig.tone} />
          {boxes} {boxes === 1 ? 'Live Box' : 'Live Boxes'} • {sig.text}
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-ink-dim">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-cyan/15 font-mono text-[10px] font-bold text-cyan">{reel.creator.handle[0].toUpperCase()}</span>
            <span className="truncate" title={`${reel.creator.badge.name}: ${reel.creator.badge.blurb}`}>@{reel.creator.handle}</span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-ink-faint">{reel.sizeBytes ? formatBytes(reel.sizeBytes, 0) : ''} · {timeAgo(reel.createdAt)}</span>
        </div>
        {jukebox && <div className="font-mono text-[10px] uppercase tracking-wider text-cyan">♫ 24/7 Jukebox Slot</div>}
      </div>
    </Link>
  )
}
