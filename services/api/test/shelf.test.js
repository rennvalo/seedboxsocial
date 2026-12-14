import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../src/db.js'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { readPieces } from '../src/tapeLabel.js'

// ---------- helpers ----------

const bstr = b => Buffer.concat([Buffer.from(`${b.length}:`), b])
const sha1 = b => createHash('sha1').update(b).digest()

/** A real tape label (bencoded .torrent) for some bytes. */
function makeReel (bytes, pieceLength = 256) {
  const hashes = []
  for (let i = 0; i < bytes.length; i += pieceLength) hashes.push(sha1(bytes.subarray(i, i + pieceLength)))
  const info = Buffer.concat([
    Buffer.from(`d6:lengthi${bytes.length}e4:name`), bstr(Buffer.from('reel.mp4')),
    Buffer.from(`12:piece lengthi${pieceLength}e6:pieces`), bstr(Buffer.concat(hashes)), Buffer.from('e')
  ])
  const label = Buffer.concat([Buffer.from('d4:info'), info, Buffer.from('e')])
  return { bytes, label, infoHash: sha1(info).toString('hex') }
}

async function setup (env = {}) {
  const config = loadConfig({
    DB_PATH: ':memory:',
    PUBLIC_SIGNAL_URL: 'wss://signal.example.test',
    SEED_DEMO: 'false',
    SHELF_DIR: mkdtempSync(join(tmpdir(), 'shelf-')),
    SHELF_MAX_GB: '0.0000025', // 2500 bytes
    SHELF_MAX_VIDEO_GB: '0.0000015', // 1500 bytes
    SHELF_MAX_MBPS: '0',
    SHELF_VIEWER_MAX_MBPS: '0',
    ...env
  })
  const db = openDb(':memory:')
  const quiet = { info () {}, warn () {} }
  const { createShelf } = await import('../src/shelf.js')
  const shelf = createShelf({ db, config, log: quiet })
  const server = createApp({ db, config, shelf }).listen(0)
  await new Promise(resolve => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  let token = null

  const call = async (method, path, body, { raw, headers = {} } = {}, tok = token) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(raw ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {}),
        ...(tok ? { authorization: `Bearer ${tok}` } : {}),
        ...headers
      },
      body: raw || (body ? JSON.stringify(body) : undefined)
    })
    const buf = Buffer.from(await res.arrayBuffer())
    let json = null
    try { json = JSON.parse(buf.toString()) } catch {}
    return { status: res.status, json, buf, headers: res.headers }
  }

  const m = await call('POST', '/api/members', { handle: 'shelf_' + randomBytes(3).toString('hex') })
  token = m.json.token

  let n = 0
  const share = async (size, pieceLength = 256) => {
    const r = makeReel(randomBytes(size), pieceLength)
    const created = await call('POST', '/api/reels', {
      title: `Tape ${++n}`, formatTag: 'Home Movie', magnetUri: `magnet:?xt=urn:btih:${r.infoHash}`, tapeLabel: r.label.toString('base64')
    })
    assert.equal(created.status, 201)
    return { ...r, id: created.json.reel.id }
  }
  const upload = async reel => {
    const res = await call('POST', `/api/reels/${reel.id}/shelf`)
    if (res.json.status !== 'uploading') return res.json
    const put = await call('PUT', `/api/reels/${reel.id}/shelf/part?offset=0`, null, { raw: reel.bytes })
    return put.json
  }
  const beat = (reel, clientId, extra = {}) => call('POST', '/api/boxes/heartbeat', { reelId: reel.id, clientId, ...extra })
  const status = async reel => (await call('GET', `/api/reels/${reel.id}/shelf`)).json.status

  const joinAs = async handle => {
    const r = await call('POST', '/api/members', { handle }, {}, null)
    token = r.json.token
  }

  return { config, shelf, call, share, upload, beat, status, joinAs, close: () => server.close() }
}

// ---------- tests ----------

test('readPieces reads the piece index', () => {
  const r = makeReel(randomBytes(1000), 256)
  const p = readPieces(r.label)
  assert.equal(p.length, 1000)
  assert.equal(p.pieceLength, 256)
  assert.equal(p.count, 4)
  assert.equal(p.pieces.length, 80)
  assert.equal(p.multiFile, false)
})

test('upload is checked piece by piece, then served as a web seed', async () => {
  const s = await setup()
  try {
    const a = await s.share(1000)
    const start = await s.call('POST', `/api/reels/${a.id}/shelf`)
    assert.equal(start.json.status, 'uploading')
    assert.equal(start.json.verifiedBytes, 0)

    // Not on air yet: no live boxes, no copy.
    assert.equal((await s.call('GET', `/api/reels/${a.id}`)).json.reel.signal.offAir, true)

    const bad = Buffer.from(a.bytes); bad[300] ^= 1
    const rejected = await s.call('PUT', `/api/reels/${a.id}/shelf/part?offset=0`, null, { raw: bad.subarray(0, 512) })
    assert.equal(rejected.status, 422)

    const ragged = await s.call('PUT', `/api/reels/${a.id}/shelf/part?offset=0`, null, { raw: a.bytes.subarray(0, 300) })
    assert.equal(ragged.status, 400, 'chunks are whole pieces')

    const first = await s.call('PUT', `/api/reels/${a.id}/shelf/part?offset=0`, null, { raw: a.bytes.subarray(0, 512) })
    assert.equal(first.json.verifiedBytes, 512)
    const skipped = await s.call('PUT', `/api/reels/${a.id}/shelf/part?offset=768`, null, { raw: a.bytes.subarray(768) })
    assert.equal(skipped.status, 409, 'chunks arrive in order')
    const last = await s.call('PUT', `/api/reels/${a.id}/shelf/part?offset=512`, null, { raw: a.bytes.subarray(512) })
    assert.equal(last.json.status, 'stored')

    const reel = (await s.call('GET', `/api/reels/${a.id}`)).json.reel
    assert.equal(reel.shelfUrl, `/api/media/${a.infoHash}`)
    assert.equal(reel.jukeboxSlot, 'mirror', 'shows as always on, with no UI change')
    assert.equal(reel.webSeedUrl, null, 'the sharer\'s own mirror field is untouched')
    assert.equal(reel.signal.offAir, false)

    const part = await s.call('GET', reel.shelfUrl, null, { headers: { range: 'bytes=100-199' } })
    assert.equal(part.status, 206)
    assert.equal(part.headers.get('content-range'), 'bytes 100-199/1000')
    assert.deepEqual(part.buf, a.bytes.subarray(100, 200))
    const whole = await s.call('GET', reel.shelfUrl)
    assert.deepEqual(whole.buf, a.bytes)
    const head = await s.call('HEAD', reel.shelfUrl)
    assert.equal(head.headers.get('content-length'), '1000')
    assert.equal((await s.call('GET', `/api/media/${'f'.repeat(40)}`)).status, 404)

    // Removing the reel removes the copy.
    assert.equal((await s.call('DELETE', `/api/reels/${a.id}`)).status, 200)
    assert.equal(existsSync(join(s.config.shelf.dir, a.infoHash)), false)
    assert.equal((await s.call('GET', reel.shelfUrl)).status, 404)
  } finally { s.close() }
})

test('at the cap, the video shared longest ago drops first; shared videos count as fresh', async () => {
  const s = await setup()
  try {
    const a = await s.share(1000)
    const b = await s.share(1000)
    assert.equal((await s.upload(a)).status, 'stored')
    assert.equal((await s.upload(b)).status, 'stored')
    // a is the oldest, but someone is sharing it right now: it counts as fresh.
    await s.beat(a, 'viewer-aaaa-1', { spinning: true })

    const c = await s.share(1000)
    assert.equal((await s.upload(c)).status, 'stored')
    assert.equal(await s.status(a), 'stored')
    assert.equal(await s.status(b), 'dropped', 'the quiet one goes')
    assert.equal(existsSync(join(s.config.shelf.dir, b.infoHash)), false)

    // b falls back to peers only: Off-Air again with nobody sharing.
    const rb = (await s.call('GET', `/api/reels/${b.id}`)).json.reel
    assert.equal(rb.shelfUrl, null)
    assert.equal(rb.signal.offAir, true)
  } finally { s.close() }
})

test('everything shared: only heavily shared videos may drop, otherwise the new one is declined', async () => {
  const s = await setup()
  try {
    const a = await s.share(1000)
    const b = await s.share(1000)
    await s.upload(a); await s.upload(b)
    await s.beat(a, 'viewer-aaaa-1', { spinning: true, complete: true })
    await s.beat(b, 'viewer-bbbb-1', { spinning: true, complete: true })

    const c = await s.share(1000)
    const declined = await s.upload(c)
    assert.equal(declined.status, 'declined')
    assert.equal(declined.reason, 'full')
    assert.equal(await s.status(a), 'stored', 'nothing dropped for a declined video')
    assert.equal(await s.status(b), 'stored')

    // b now has 3 full copies online (the default SHELF_SAFE_COPIES).
    await s.beat(b, 'viewer-bbbb-2', { spinning: true, complete: true })
    await s.beat(b, 'viewer-bbbb-3', { spinning: true, complete: true })
    // a half-watched copy is not a full copy
    await s.beat(a, 'viewer-aaaa-2', { spinning: true, complete: false })
    await s.beat(a, 'viewer-aaaa-3', { spinning: true, complete: false })

    assert.equal((await s.upload(c)).status, 'stored', 'trying again later works')
    assert.equal(await s.status(b), 'dropped', 'peers can carry the heavily shared one')
    assert.equal(await s.status(a), 'stored')
  } finally { s.close() }
})

test('too-big videos and concurrent reservations', async () => {
  const s = await setup()
  try {
    const big = await s.share(2000)
    const r = await s.upload(big)
    assert.equal(r.status, 'declined')
    assert.equal(r.reason, 'too-big')

    // Two uploads at once: the second sees the first's reservation.
    const a = await s.share(1200)
    const b = await s.share(1200)
    const c = await s.share(1200)
    const ra = await s.call('POST', `/api/reels/${a.id}/shelf`)
    const rb = await s.call('POST', `/api/reels/${b.id}/shelf`)
    assert.equal(ra.json.status, 'uploading')
    assert.equal(rb.json.status, 'uploading')
    const rc = await s.call('POST', `/api/reels/${c.id}/shelf`)
    assert.equal(rc.json.status, 'declined', 'uploads in progress are never dropped')
  } finally { s.close() }
})

test('a lowered cap is enforced by the sweep', async () => {
  const s = await setup()
  try {
    const a = await s.share(1000)
    const b = await s.share(1000)
    await s.upload(a); await s.upload(b)
    s.config.shelf.maxBytes = 1500
    s.shelf.sweep()
    assert.equal(await s.status(a), 'dropped')
    assert.equal(await s.status(b), 'stored')
  } finally { s.close() }
})

test('bandwidth: per-viewer speed cap and monthly allowance', async () => {
  const s = await setup({ SHELF_VIEWER_MAX_MBPS: '0.04', SHELF_MONTHLY_GB: '0.0000015' })
  try {
    const a = await s.share(1000)
    await s.upload(a)
    const url = `/api/media/${a.infoHash}`
    const t0 = Date.now()
    const first = await s.call('GET', url)
    assert.equal(first.status, 200)
    // 1000 bytes at 40 kbit/s = 200 ms
    assert.ok(Date.now() - t0 >= 150, `throttled (${Date.now() - t0} ms)`)
    await s.call('GET', url) // 2000 bytes sent: over the 1500-byte allowance
    assert.equal((await s.call('GET', url)).status, 503)
    const reel = (await s.call('GET', `/api/reels/${a.id}`)).json.reel
    assert.equal(reel.shelfUrl, null, 'players stop being sent to the shelf')
    assert.equal(reel.jukeboxSlot, 'none')
  } finally { s.close() }
})

test('SHELF_MAX_GB=0 turns the shelf off: the site works as before', async () => {
  const s = await setup({ SHELF_MAX_GB: '0' })
  try {
    assert.equal(s.config.shelf.enabled, false)
    const a = await s.share(1000)
    const r = await s.call('POST', `/api/reels/${a.id}/shelf`)
    assert.equal(r.json.status, 'off')
    const reel = (await s.call('GET', `/api/reels/${a.id}`)).json.reel
    assert.equal(reel.shelfUrl, null)
    assert.equal(reel.jukeboxSlot, 'none')
    assert.equal((await s.call('GET', `/api/media/${a.infoHash}`)).status, 404)
  } finally { s.close() }
})

test('sharing a video that is already listed makes you another source, and lets you give the server its copy', async () => {
  const s = await setup()
  try {
    const a = await s.share(1000)
    // Someone else, with the identical file, shares it again.
    await s.joinAs('second_sharer')
    const again = await s.call('POST', '/api/reels', {
      title: 'Same tape, new name', formatTag: 'VHS Rip', magnetUri: `magnet:?xt=urn:btih:${a.infoHash}`, tapeLabel: a.label.toString('base64')
    })
    assert.equal(again.status, 200)
    assert.equal(again.json.joined, true)
    assert.equal(again.json.reel.id, a.id, 'no duplicate listing')
    assert.equal(again.json.reel.title, 'Tape 1', 'the original listing is kept')

    // They can put it on the shelf (every piece is checked)...
    assert.equal((await s.upload(a)).status, 'stored')
    const reel = (await s.call('GET', `/api/reels/${a.id}`)).json.reel
    assert.equal(reel.signal.offAir, false)
    // ...but only the original sharer can remove it.
    assert.equal((await s.call('DELETE', `/api/reels/${a.id}/shelf`)).status, 403)
    assert.equal((await s.call('DELETE', `/api/reels/${a.id}`)).status, 403)
  } finally { s.close() }
})
