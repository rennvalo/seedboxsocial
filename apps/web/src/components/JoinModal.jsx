import { useState } from 'react'
import { useApp } from '../state/AppState.jsx'
import { Modal, Spinner } from './ui.jsx'

export default function JoinModal () {
  const { setJoinOpen, join, notify } = useApp()
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const m = await join(handle.trim(), displayName.trim() || undefined)
      notify(`Welcome to the club, @${m.handle}. Your member card is laminated.`)
      setJoinOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Get a Member Card" onClose={() => setJoinOpen(false)}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-ink-dim">Pick a call sign. Your card lives in this browser, so no passwords, no email, no fuss.</p>
        <div>
          <label className="label" htmlFor="handle">Handle</label>
          <div className="flex items-center rounded-lg border border-line bg-obsidian focus-within:border-cyan">
            <span className="pl-3 font-mono text-ink-faint">@</span>
            <input id="handle" className="w-full bg-transparent px-1 py-2 text-sm outline-none" required pattern="[A-Za-z0-9_]{3,24}" value={handle} onChange={e => setHandle(e.target.value)} placeholder="basement_vhs" autoFocus />
          </div>
          <p className="mt-1 font-mono text-[11px] text-ink-faint">3-24 letters, numbers, underscores</p>
        </div>
        <div>
          <label className="label" htmlFor="dname">Display name (optional)</label>
          <input id="dname" className="input" maxLength={48} value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Basement VHS" />
        </div>
        {error && <div className="rounded border border-onair/40 bg-onair/10 p-2 text-sm text-onair">{error}</div>}
        <button className="btn-amber w-full" disabled={busy}>{busy ? <Spinner /> : '▶'} Laminate my card</button>
      </form>
    </Modal>
  )
}
