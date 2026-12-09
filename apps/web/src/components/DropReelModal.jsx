import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Api } from '../lib/api.js'
import { inspectMp4, probeVideo } from '../lib/mp4Inspect.js'
import { registerCreatorBox, spinFile, boxStats } from '../lib/p2p.js'
import { formatBytes, formatDuration, formatSpeed, FORMAT_TAGS } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'
import { Modal, RouteBadge, Spinner, Stat, Toggle } from './ui.jsx'

const titleFromFile = name => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)

function DropZone ({ onFile }) {
  const [over, setOver] = useState(false)
  const input = useRef(null)
  return (
    <div
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f) }}
      onClick={() => input.current?.click()}
      className={`grid cursor-pointer place-items-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition ${over ? 'border-amber bg-amber/5' : 'border-line hover:border-ink-faint'}`}
    >
      <div>
        <div className="text-4xl" aria-hidden>📼</div>
        <p className="mt-3 font-semibold">Drop a tape here, or click to browse</p>
        <p className="mt-1 text-sm text-ink-dim">MP4 with H.264 video + AAC audio. The file stays on your computer.</p>
        <p className="mt-1 font-mono text-[11px] text-ink-faint">Your browser fingerprints it locally and becomes the first Live Box.</p>
      </div>
      <input ref={input} type="file" accept="video/mp4,.mp4,.m4v" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
    </div>
  )
}

/** Live "On Air" panel for the creator after publishing. */
function OnAir ({ reel, torrent, onClose }) {
  const [st, setSt] = useState(null)
  const [viewers, setViewers] = useState([])
  useEffect(() => {
    const t = setInterval(() => {
      const s = boxStats(reel.id)
      setSt(s)
      setViewers((torrent.wires || []).filter(w => w.type !== 'webSeed').map(w => ({ id: w.peerId?.slice?.(0, 8) || '????', up: w.uploaded || 0 })))
    }, 1000)
    return () => clearInterval(t)
  }, [reel.id, torrent])
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-onair/40 bg-onair/10 p-4">
        <div className="flex items-center gap-2 font-mono text-sm font-bold uppercase tracking-widest text-onair">
          <span className="h-2.5 w-2.5 animate-blink rounded-full bg-onair" /> On Air
        </div>
        <p className="mt-1 text-sm">"{reel.title}" is live. This tab is the primary SeedBox: <b>keep it open</b> so viewers can tune in{reel.jukeboxSlot === 'mirror' ? ' (your Jukebox mirror covers you when it is closed)' : ''}.</p>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Viewer decks" value={viewers.length} tone="amber" />
        <Stat label="↑ Upload" value={formatSpeed(st?.uploadSpeed)} tone="cyan" />
        <Stat label="Shared" value={formatBytes(st?.uploaded || 0)} />
        <div><div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">Route</div><RouteBadge route={st?.route || 'unknown'} /></div>
      </div>
      <div className="rounded-lg border border-line bg-obsidian p-3 font-mono text-xs">
        <div className="mb-1 text-ink-faint">CONNECTED DECKS</div>
        {viewers.length === 0
          ? <div className="text-ink-dim">Nobody yet. Share the link and pour a drink. <span className="animate-blink">▌</span></div>
          : viewers.map((v, i) => <div key={i} className="flex justify-between"><span className="text-cyan">deck-{v.id}</span><span>{formatBytes(v.up)} sent</span></div>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to={`/watch/${reel.slug}`} onClick={onClose} className="btn-amber">Open the Deck</Link>
        <button className="btn-ghost" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/watch/${reel.slug}`) }}>⧉ Copy watch link</button>
        <button className="btn-ghost ml-auto" onClick={onClose}>Close (keeps spinning)</button>
      </div>
    </div>
  )
}

export default function DropReelModal () {
  const { setDropOpen, notify, demoMode } = useApp()
  const [file, setFile] = useState(null)
  const [check, setCheck] = useState(null)
  const [probe, setProbe] = useState(null)
  const [checking, setChecking] = useState(false)
  const [form, setForm] = useState({ title: '', description: '', formatTag: 'Home Movie', jukebox: false, jukeboxKind: 'mirror', webSeedUrl: '' })
  const [phase, setPhase] = useState('pick') // pick | form | spinning | onair
  const [error, setError] = useState(null)
  const [published, setPublished] = useState(null)
  const close = () => setDropOpen(false)

  const onFile = async f => {
    setFile(f); setError(null); setChecking(true); setPhase('form')
    setForm(s => ({ ...s, title: s.title || titleFromFile(f.name) }))
    const [c, p] = await Promise.all([inspectMp4(f), probeVideo(f)])
    if (c.ok && !p.playable) c.problems.push('Your browser could not decode this file. Re-export as H.264 + AAC MP4.')
    c.ok = c.problems.length === 0
    setCheck(c); setProbe(p); setChecking(false)
  }

  const submit = async e => {
    e.preventDefault()
    setError(null)
    const mirror = form.jukebox && form.jukeboxKind === 'mirror' ? form.webSeedUrl.trim() : ''
    if (form.jukebox && form.jukeboxKind === 'mirror' && !/^https:\/\//.test(mirror) && !/^http:\/\/localhost/.test(mirror)) {
      return setError('Jukebox mirror must be an https:// URL to the exact same file.')
    }
    setPhase('spinning')
    try {
      const spun = await spinFile(file, { webSeedUrl: mirror || undefined })
      const { reel } = await Api.createReel({
        title: form.title,
        description: form.description,
        formatTag: form.formatTag,
        magnetUri: spun.magnetUri,
        tapeLabel: spun.tapeLabel,
        fileName: file.name,
        sizeBytes: file.size,
        durationSec: probe?.duration || null,
        thumbData: probe?.thumb || null,
        jukeboxSlot: form.jukebox ? form.jukeboxKind : 'none',
        webSeedUrl: mirror || null
      })
      registerCreatorBox(reel, spun.torrent)
      setPublished({ reel, torrent: spun.torrent })
      setPhase('onair')
      notify('Spinning the Reel. You are on the air!')
    } catch (err) {
      setError(err.message || String(err))
      setPhase('form')
    }
  }

  return (
    <Modal title={phase === 'onair' ? 'On Air' : 'Drop a Reel'} onClose={close} wide>
      {phase === 'pick' && <DropZone onFile={onFile} />}

      {phase === 'onair' && published && <OnAir reel={published.reel} torrent={published.torrent} onClose={close} />}

      {(phase === 'form' || phase === 'spinning') && file && (
        <form onSubmit={submit} className="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="aspect-video overflow-hidden rounded-lg border border-line bg-black">
              {probe?.thumb ? <img src={probe.thumb} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-ink-faint">{checking ? <Spinner /> : 'No preview'}</div>}
            </div>
            <div className="space-y-1 font-mono text-[11px] text-ink-dim">
              <div className="truncate text-ink" title={file.name}>{file.name}</div>
              <div>{formatBytes(file.size)}{probe?.duration ? ` · ${formatDuration(probe.duration)}` : ''}{probe?.width ? ` · ${probe.width}×${probe.height}` : ''}</div>
              {check && <div>container {check.container || '?'} · video {check.video || 'none'} · audio {check.audio || 'none'}</div>}
            </div>
            {checking && <div className="flex items-center gap-2 text-xs text-ink-dim"><Spinner /> Checking the tape format…</div>}
            {check && check.ok && <div className="rounded border border-signal-good/40 bg-signal-good/10 p-2 text-xs text-signal-good">✓ Web-ready: H.264 + AAC</div>}
            {check?.problems.map(p => <div key={p} className="rounded border border-onair/40 bg-onair/10 p-2 text-xs text-onair">✕ {p}</div>)}
            {check?.warnings.map(w => <div key={w} className="rounded border border-amber/40 bg-amber/10 p-2 text-xs text-amber">! {w}</div>)}
            <button type="button" className="text-xs text-ink-dim underline hover:text-ink" onClick={() => { setFile(null); setCheck(null); setProbe(null); setPhase('pick') }}>Choose a different tape</button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="label" htmlFor="reel-title">Title</label>
              <input id="reel-title" className="input" required minLength={2} maxLength={90} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="reel-desc">Liner notes</label>
              <textarea id="reel-desc" className="input min-h-20" maxLength={600} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Who, what, when, and why is the dog wearing a hat?" />
            </div>
            <div>
              <span className="label">Format tag</span>
              <div className="flex flex-wrap gap-2">
                {FORMAT_TAGS.map(t => (
                  <button type="button" key={t} onClick={() => setForm({ ...form, formatTag: t })}
                    className={`rounded-md border px-3 py-1.5 font-mono text-xs ${form.formatTag === t ? 'border-amber bg-amber/10 text-amber' : 'border-line text-ink-dim hover:text-ink'}`}>{t}</button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-line bg-obsidian p-3">
              <Toggle id="jukebox" tone="cyan" checked={form.jukebox} onChange={v => setForm({ ...form, jukebox: v })}
                label="24/7 Jukebox Slot" hint="Keeps the reel playable when your laptop is closed, and for viewers on locked-down Wi-Fi." />
              {form.jukebox && (
                <div className="mt-3 space-y-3 pl-1">
                  <div className="flex gap-2">
                    {[['mirror', 'My HTTPS mirror'], ['simulated', 'Simulated paid slot']].map(([k, l]) => (
                      <button type="button" key={k} onClick={() => setForm({ ...form, jukeboxKind: k })}
                        className={`rounded-md border px-3 py-1.5 text-xs ${form.jukeboxKind === k ? 'border-cyan bg-cyan/10 text-cyan' : 'border-line text-ink-dim'}`}>{l}</button>
                    ))}
                  </div>
                  {form.jukeboxKind === 'mirror'
                    ? (
                      <div>
                        <label className="label" htmlFor="ws-url">Web seed URL (ws=)</label>
                        <input id="ws-url" className="input font-mono" type="url" placeholder="https://files.example.com/my-reel.mp4" value={form.webSeedUrl} onChange={e => setForm({ ...form, webSeedUrl: e.target.value })} />
                        <p className="mt-1 text-xs text-ink-dim">Must serve the byte-identical file with HTTP range requests and CORS (allow headers: Range, Cache-Control). S3, R2, B2 or any static host works.</p>
                      </div>
                      )
                    : (
                      <div className="rounded border border-cyan/30 bg-cyan/5 p-3 text-xs text-ink-dim">
                        <div className="flex items-center justify-between font-mono text-cyan"><span>JUKEBOX SLOT · 1 REEL</span><span>$3.00/mo <span className="text-ink-faint line-through">$4.99</span></span></div>
                        <p className="mt-1">Billing is simulated: nothing is charged and no file leaves your machine. Simulated slots only broadcast in Demo Signal mode{demoMode ? ' (which is on)' : ''}.</p>
                      </div>
                      )}
                </div>
              )}
            </div>

            {error && <div data-testid="drop-error" className="rounded border border-onair/40 bg-onair/10 p-2 text-sm text-onair">{error}</div>}
            <div className="flex items-center gap-3">
              <button className="btn-amber" disabled={!check?.ok || phase === 'spinning'}>
                {phase === 'spinning' ? <><Spinner /> Threading the tape…</> : '◎ Spin the Reel'}
              </button>
              <span className="text-xs text-ink-dim">{phase === 'spinning' ? 'Fingerprinting chunks in your browser. Big tapes take a minute.' : 'Nothing is uploaded: only the title, tags and the tape label.'}</span>
            </div>
          </div>
        </form>
      )}
    </Modal>
  )
}
