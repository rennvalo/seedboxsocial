import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Api } from '../lib/api.js'
import { inspectMp4, probeVideo } from '../lib/mp4Inspect.js'
import { discard, registerCreatorBox, spinFile, boxStats } from '../lib/p2p.js'
import { canRemember, pickVideo, rememberFile } from '../lib/fileHandles.js'
import { saveCopy } from '../lib/reelCache.js'
import { isStaleBuildError, reloadForUpdate } from '../lib/update.js'
import { formatBytes, formatDuration, FORMAT_TAGS } from '../lib/format.js'
import { useApp } from '../state/AppState.jsx'
import { Modal, Spinner } from './ui.jsx'

const titleFromFile = name => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)
const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1)

function PickZone ({ onPick }) {
  const [over, setOver] = useState(false)
  const input = useRef(null)
  const browse = async () => {
    if (canRemember()) {
      try { const r = await pickVideo({ anyVideo: true }); if (r) onPick(r.file, r.handle); return } catch {}
    }
    input.current?.click()
  }
  return (
    <div
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault(); setOver(false)
        const item = e.dataTransfer.items?.[0]
        // Ask for the handle during the drop event itself (browsers only allow it then).
        const handlePromise = item?.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)
        const f = e.dataTransfer.files?.[0]
        if (f) handlePromise.then(h => onPick(f, h?.kind === 'file' ? h : null))
      }}
      onClick={browse}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') browse() }}
      className={`grid cursor-pointer place-items-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition ${over ? 'border-amber bg-amber/5' : 'border-line hover:border-ink-faint'}`}
    >
      <div>
        <div className="text-5xl" aria-hidden>📼</div>
        <p className="mt-3 text-lg font-semibold">Choose a video</p>
        <p className="mt-1 text-sm text-ink-dim">or drag it here</p>
        <p className="mt-4 text-xs text-ink-faint">Your video stays on your computer. Nothing is uploaded.</p>
      </div>
      <input ref={input} type="file" accept="video/*,.mp4,.m4v,.mov" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onPick(f, null); e.target.value = '' }} />
    </div>
  )
}

/** Shown once the video is live: the link to send, and who is watching. */
function Live ({ reel, onClose, convertedFile }) {
  const [watching, setWatching] = useState(0)
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}/watch/${reel.slug}`
  const saveUrl = useMemo(() => convertedFile && URL.createObjectURL(convertedFile), [convertedFile])
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch {}
  }
  useEffect(() => { copy() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => setWatching(boxStats(reel.id)?.wires || 0), 1000)
    return () => clearInterval(t)
  }, [reel.id])
  return (
    <div className="space-y-5 text-center">
      <div>
        <div className="text-4xl" aria-hidden>📺</div>
        <h3 className="mt-2 text-xl font-bold">"{reel.title}" is on the air!</h3>
        <p className="mt-1 text-sm text-ink-dim">Send this link to anyone you want to watch it.</p>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-obsidian p-2">
        <input readOnly value={link} className="min-w-0 flex-1 bg-transparent px-2 font-mono text-sm outline-none" onFocus={e => e.target.select()} aria-label="Link to your video" />
        <button className="btn-amber shrink-0" onClick={copy}>{copied ? '✓ Copied' : 'Copy link'}</button>
      </div>
      <p className="font-mono text-sm" data-testid="watching-now">
        <span className={watching ? 'text-signal-good' : 'text-ink-dim'}>● {watching} {watching === 1 ? 'person' : 'people'} watching now</span>
      </p>
      <div className="rounded-lg border border-amber/30 bg-amber/5 p-3 text-left text-sm text-ink-dim">
        <b className="text-amber">Keep this tab open.</b> Your computer is what plays the video for everyone.
        If you close it, the video goes offline until you come back, and then we'll help you put it back on.
        {convertedFile && (
          <span className="mt-2 block">
            We converted this video, so to put it back online later you'll need this version.{' '}
            <a className="text-amber underline" download={convertedFile.name} href={saveUrl} data-testid="save-converted">Save a copy</a>
          </span>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Link to={`/watch/${reel.slug}`} onClick={onClose} className="btn-ghost">Watch it</Link>
        <button className="btn-ghost" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

export default function DropReelModal () {
  const { setDropOpen, notify, member, ensureMember } = useApp()
  const [file, setFile] = useState(null)
  const [handle, setHandle] = useState(null)
  const [check, setCheck] = useState(null)
  const [probe, setProbe] = useState(null)
  const [form, setForm] = useState({ title: '', name: '', description: '', formatTag: 'Home Movie', webSeedUrl: '', allowSave: true })
  const [phase, setPhase] = useState('pick') // pick | form | sharing | live
  const [error, setError] = useState(null)
  const [published, setPublished] = useState(null)
  const [converting, setConverting] = useState(null) // null, or 0..1 while converting
  const [converted, setConverted] = useState(false)
  const prep = useRef(null) // background fingerprinting, started as soon as the file checks out

  // Closed without sharing: drop the prepared video. (discard() never touches a
  // video that was published, because published videos are registered boxes.)
  useEffect(() => () => { prep.current?.then(s => discard(s?.infoHash)).catch(() => {}) }, [])

  const close = () => setDropOpen(false)

  const reset = () => {
    if (prep.current) prep.current.then(s => discard(s?.infoHash)).catch(() => {})
    prep.current = null
    setFile(null); setHandle(null); setCheck(null); setProbe(null); setError(null); setPhase('pick')
  }

  const onPick = async (f, h) => {
    setFile(f); setHandle(h); setError(null); setCheck(null); setProbe(null); setConverting(null); setConverted(false); setPhase('form')
    setForm(s => ({ ...s, title: capitalize(titleFromFile(f.name)) }))
    let [c, p] = await Promise.all([inspectMp4(f), probeVideo(f)])
    if (c.ok && !p.playable) c.problems.push('Your browser could not play this file.')
    c.ok = c.problems.length === 0
    if (!c.ok) {
      // Not a web-friendly MP4 (e.g. an iPhone .mov or HEVC video): convert it
      // here in the browser instead of asking people to export it themselves.
      setConverting(0)
      try {
        const { convertToWebMp4 } = await import('../lib/convert.js')
        const out = await convertToWebMp4(f, x => setConverting(x))
        f = out.file
        ;[c, p] = await Promise.all([inspectMp4(f), probeVideo(f)])
        if (c.ok && !p.playable) c.problems.push('Your browser could not play the converted video.')
        c.ok = c.problems.length === 0
        c.convertNotes = out.notes
        setFile(f); setHandle(null); setConverted(c.ok)
      } catch (err) {
        // The converter's code is from an older build of the site: reload to get the new one.
        if (isStaleBuildError(err) && reloadForUpdate()) return
        c.problems.unshift(err.message || String(err))
        c.convertFailed = true
      }
      setConverting(null)
    }
    setCheck(c); setProbe(p)
    if (c.ok) {
      prep.current = spinFile(f)
      prep.current.catch(() => {})
    }
  }

  const share = async e => {
    e.preventDefault()
    setError(null)
    const mirror = form.webSeedUrl.trim()
    if (mirror && !/^https:\/\//.test(mirror) && !/^http:\/\/localhost/.test(mirror)) {
      return setError('The always-on copy must be an https:// link to the exact same file.')
    }
    setPhase('sharing')
    try {
      if (!member) await ensureMember(form.name)
      let spun = await prep.current
      if (mirror) {
        // The always-on link is part of the video's label, so prepare it again with the link.
        await discard(spun.infoHash)
        spun = await spinFile(file, { webSeedUrl: mirror })
      }
      const { reel, joined } = await Api.createReel({
        title: form.title.trim() || capitalize(titleFromFile(file.name)) || 'Untitled tape',
        description: form.description,
        formatTag: form.formatTag,
        magnetUri: spun.magnetUri,
        tapeLabel: spun.tapeLabel,
        fileName: file.name,
        sizeBytes: file.size,
        durationSec: probe?.duration || null,
        thumbData: probe?.thumb || null,
        jukeboxSlot: mirror ? 'mirror' : 'none',
        webSeedUrl: mirror || null,
        allowSave: form.allowSave
      })
      registerCreatorBox(reel, spun.torrent)
      rememberFile(reel.infoHash, handle)
      saveCopy(reel.infoHash, file) // in the background: lets the site bring it back online by itself next time
      setPublished(reel)
      setPhase('live')
      // joined: this exact video was already listed (maybe stuck offline); now
      // this browser shares it too, and its copy can go on the server.
      notify(joined ? 'This video was already on the site. You\'re sharing it now, so it\'s back on the air. Link copied!' : 'Your video is on the air. Link copied!')
    } catch (err) {
      setError(err.message || String(err))
      setPhase('form')
    }
  }

  const sharing = phase === 'sharing'

  return (
    <Modal title={phase === 'live' ? 'On the Air' : 'Share a video'} onClose={close} wide={phase === 'form' || sharing}>
      {phase === 'pick' && <PickZone onPick={onPick} />}

      {phase === 'live' && published && <Live reel={published} onClose={close} convertedFile={converted ? file : null} />}

      {(phase === 'form' || sharing) && file && (
        <form onSubmit={share} className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
          <div className="space-y-2">
            <div className="aspect-video overflow-hidden rounded-lg border border-line bg-black">
              {probe?.thumb ? <img src={probe.thumb} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-ink-faint">{check ? 'No preview' : <Spinner />}</div>}
            </div>
            <div className="truncate font-mono text-[11px] text-ink-dim" title={file.name}>
              {formatBytes(file.size)}{probe?.duration ? ` · ${formatDuration(probe.duration)}` : ''}
            </div>
            <button type="button" className="text-xs text-ink-dim underline hover:text-ink" onClick={reset} disabled={sharing}>Choose a different video</button>
          </div>

          <div className="space-y-4">
            {!check && converting === null && <div className="flex items-center gap-2 text-sm text-ink-dim"><Spinner /> Checking your video…</div>}

            {converting !== null && (
              <div className="space-y-2 text-sm" data-testid="converting">
                <div className="flex items-center gap-2 text-ink-dim"><Spinner /> Getting your video ready so it plays everywhere… {Math.round(converting * 100)}%</div>
                <div className="h-2 overflow-hidden rounded bg-obsidian"><div className="h-full bg-amber transition-all" style={{ width: `${Math.round(converting * 100)}%` }} /></div>
                <p className="text-xs text-ink-faint">This happens on your device. Keep this page open.</p>
              </div>
            )}

            {converted && check?.ok && (
              <p className="text-xs text-ink-dim" data-testid="converted-note">✓ Converted to a format every device can play.{check.convertNotes?.length ? ' ' + check.convertNotes.join(' ') : ''}</p>
            )}

            {check && !check.ok && (
              <div className="rounded-lg border border-onair/40 bg-onair/10 p-4 text-sm">
                <b className="text-onair">This video can't be shared.</b>
                <p className="mt-1 text-ink-dim">{check.convertFailed ? check.problems[0] : 'We tried to convert it, but the result still would not play. Try exporting it as MP4.'}</p>
                <details className="mt-2 text-xs text-ink-faint">
                  <summary className="cursor-pointer">What's wrong with it?</summary>
                  <ul className="mt-1 list-disc pl-5">{check.problems.map(p => <li key={p}>{p}</li>)}</ul>
                </details>
              </div>
            )}

            {check?.ok && (
              <>
                <div>
                  <label className="label" htmlFor="reel-title">Title</label>
                  <input id="reel-title" className="input" maxLength={90} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} disabled={sharing} />
                </div>
                {!member && (
                  <div>
                    <label className="label" htmlFor="your-name">Your name</label>
                    <input id="your-name" className="input" required minLength={1} maxLength={48} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="So people know who shared it" disabled={sharing} />
                  </div>
                )}

                <details className="rounded-lg border border-line bg-obsidian px-3 py-2">
                  <summary className="cursor-pointer text-sm text-ink-dim">More options</summary>
                  <div className="mt-3 space-y-4 pb-1">
                    <div>
                      <label className="label" htmlFor="reel-desc">Description</label>
                      <textarea id="reel-desc" className="input min-h-20" maxLength={600} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Who, what, when, and why is the dog wearing a hat?" />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input id="allow-save" type="checkbox" className="accent-amber" checked={form.allowSave} onChange={e => setForm({ ...form, allowSave: e.target.checked })} />
                      Let viewers save this video to their device
                    </label>
                    <div>
                      <span className="label">Kind of tape</span>
                      <div className="flex flex-wrap gap-2">
                        {FORMAT_TAGS.map(t => (
                          <button type="button" key={t} onClick={() => setForm({ ...form, formatTag: t })}
                            className={`rounded-md border px-3 py-1.5 font-mono text-xs ${form.formatTag === t ? 'border-amber bg-amber/10 text-amber' : 'border-line text-ink-dim hover:text-ink'}`}>{t}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="label" htmlFor="ws-url">Always-on copy (24/7 Jukebox)</label>
                      <input id="ws-url" className="input font-mono" type="url" placeholder="https://files.example.com/my-video.mp4" value={form.webSeedUrl} onChange={e => setForm({ ...form, webSeedUrl: e.target.value })} />
                      <p className="mt-1 text-xs text-ink-dim">Optional. If the same file is also online somewhere (S3, R2, any web host), paste its link and the video keeps playing even when your computer is off.</p>
                    </div>
                  </div>
                </details>
              </>
            )}

            {error && <div data-testid="drop-error" className="rounded border border-onair/40 bg-onair/10 p-2 text-sm text-onair">{error}</div>}

            {check?.ok && (
              <button className="btn-amber w-full py-3 text-base" disabled={sharing}>
                {sharing ? <><Spinner /> Getting it ready…</> : 'Share it'}
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  )
}
