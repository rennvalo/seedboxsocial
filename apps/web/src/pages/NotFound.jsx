import { Link } from 'react-router'
import { SmpteBars } from '../components/DeadAir.jsx'

export default function NotFound () {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="relative aspect-video overflow-hidden rounded-xl border border-line">
        <SmpteBars />
        <div className="absolute inset-0 grid place-items-center">
          <div className="rounded border-2 border-white bg-black/85 px-6 py-4 text-center font-mono">
            <div className="text-2xl font-bold text-white">404 · NO SIGNAL</div>
            <div className="mt-1 text-xs text-ink-dim">This channel is not in the listings.</div>
            <Link to="/" className="btn-amber mt-3">Back to the Guide</Link>
          </div>
        </div>
      </div>
    </div>
  )
}
