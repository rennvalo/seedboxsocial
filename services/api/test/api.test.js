import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { openDb } from '../src/db.js'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { seedDemo } from '../src/seed.js'
import { makeTurnCredentials } from '../src/turn.js'
import { badgeFor } from '../src/badges.js'
import { tapeLabelInfoHash } from '../src/tapeLabel.js'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const config = loadConfig({
  DB_PATH: ':memory:',
  SHELF_DIR: mkdtempSync(join(tmpdir(), 'shelf-')),
  PUBLIC_SIGNAL_URL: 'wss://signal.example.test',
  TURN_SECRET: 'test-secret',
  TURN_URLS: 'turns:relay.example.test:443?transport=tcp,turn:relay.example.test:3478?transport=udp',
  BOX_TTL_SECONDS: '45'
})
let server, base, token

const call = async (method, path, body, tok = token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch {}
  return { status: res.status, json, text }
}

// A minimal bencoded tape label with a matching info hash.
const info = Buffer.from('d6:lengthi1024e4:name8:reel.mp412:piece lengthi16384e6:pieces20:aaaaaaaaaaaaaaaaaaaae')
const label = Buffer.concat([Buffer.from('d8:announce27:wss://signal.example.test/x4:info'), info, Buffer.from('e')])
const infoHash = createHash('sha1').update(info).digest('hex')

before(async () => {
  const db = openDb(':memory:')
  seedDemo(db, config)
  server = createApp({ db, config }).listen(0)
  await new Promise(resolve => server.once('listening', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

test('health', async () => {
  const r = await call('GET', '/api/health')
  assert.equal(r.status, 200)
  assert.equal(r.json.ok, true)
})

test('TURN credentials follow the coturn REST scheme', () => {
  const c = makeTurnCredentials({ secret: 's3cret', ttlSeconds: 60, label: 'bob', now: 1_000_000 })
  assert.equal(c.username, `${1000 + 60}:bob`)
  assert.equal(c.credential, createHmac('sha1', 's3cret').update(c.username).digest('base64'))
})

test('network-check returns probes and short-lived relay credentials', async () => {
  const r = await call('GET', '/api/network-check', null, null)
  assert.equal(r.status, 200)
  assert.equal(r.json.signalUrl, 'wss://signal.example.test')
  assert.deepEqual(r.json.probes.turn443, ['turns:relay.example.test:443?transport=tcp'])
  const turn = r.json.iceServers.find(s => s.username)
  assert.ok(turn, 'has TURN server entry')
  const expiry = Number(turn.username.split(':')[0])
  assert.ok(expiry * 1000 > Date.now())
})

test('tape label info hash parser', () => {
  assert.equal(tapeLabelInfoHash(label), infoHash)
  assert.equal(tapeLabelInfoHash(Buffer.from('garbage')), null)
})

test('badges', () => {
  assert.equal(badgeFor(0, 0).id, 'fresh-tape')
  assert.equal(badgeFor(1e6, 9e8).id, 'signal-vampire')
  assert.equal(badgeFor(1e9, 1e9).id, 'basement-broadcaster')
  assert.equal(badgeFor(3e9, 1e9).id, 'neighborhood-jukebox')
  assert.equal(badgeFor(9e9, 1e9).id, 'public-access-legend')
})

test('demo listings are seeded', async () => {
  const r = await call('GET', '/api/reels', null, null)
  assert.equal(r.status, 200)
  assert.ok(r.json.reels.length >= 8)
  assert.ok(r.json.reels.every(x => x.signal.liveBoxes === 0))
})

test('member card, drop a reel, heartbeats, spin requests', async () => {
  const m = await call('POST', '/api/members', { handle: 'test_deck', displayName: 'Test Deck' }, null)
  assert.equal(m.status, 201)
  token = m.json.token
  assert.equal(m.json.member.badge.id, 'fresh-tape')

  const dup = await call('POST', '/api/members', { handle: 'TEST_deck' }, null)
  assert.equal(dup.status, 409)

  const badLabel = await call('POST', '/api/reels', {
    title: 'Mismatch', formatTag: 'MiniDV', magnetUri: `magnet:?xt=urn:btih:${'0'.repeat(40)}`, tapeLabel: label.toString('base64')
  })
  assert.equal(badLabel.status, 400)

  const created = await call('POST', '/api/reels', {
    title: 'Test Tape',
    description: 'hi',
    formatTag: 'MiniDV',
    magnetUri: `magnet:?xt=urn:btih:${infoHash}&dn=reel.mp4&tr=udp%3A%2F%2Fnope.example%3A80`,
    tapeLabel: label.toString('base64'),
    fileName: 'reel.mp4',
    sizeBytes: 1024,
    durationSec: 12.5,
    jukeboxSlot: 'mirror',
    webSeedUrl: 'https://cdn.example.test/reel.mp4'
  })
  assert.equal(created.status, 201, created.text)
  const reel = created.json.reel
  assert.match(reel.magnetUri, /tr=wss%3A%2F%2Fsignal\.example\.test/)
  assert.doesNotMatch(reel.magnetUri, /udp%3A/, 'non-browser announce URLs are dropped')
  assert.match(reel.magnetUri, /ws=https%3A%2F%2Fcdn\.example\.test/)
  assert.equal(reel.signal.offAir, false, 'jukebox keeps it on air')
  assert.equal(reel.allowSave, true, 'saving is allowed unless the sharer turns it off')

  const noSave = await call('POST', '/api/reels', {
    title: 'No Save', formatTag: 'VHS Rip', magnetUri: `magnet:?xt=urn:btih:${'2'.repeat(40)}`, allowSave: false
  })
  assert.equal(noSave.status, 201, noSave.text)
  assert.equal(noSave.json.reel.allowSave, false)
  assert.equal((await call('DELETE', `/api/reels/${noSave.json.reel.id}`)).status, 200)

  const insecure = await call('POST', '/api/reels', {
    title: 'Insecure', formatTag: 'VHS Rip', magnetUri: `magnet:?xt=urn:btih:${'1'.repeat(40)}`, jukeboxSlot: 'mirror', webSeedUrl: 'http://x.test/a.mp4'
  })
  assert.equal(insecure.status, 400)

  const tl = await fetch(`${base}/api/reels/${reel.slug}/tape-label`)
  assert.equal(tl.status, 200)
  assert.deepEqual(Buffer.from(await tl.arrayBuffer()), label)

  // creator heartbeat
  const hb = await call('POST', '/api/boxes/heartbeat', { reelId: reel.id, clientId: 'creator-tab-1', role: 'creator', route: 'home-p2p', upBytes: 5_000_000, downBytes: 0 })
  assert.equal(hb.status, 200, hb.text)
  assert.equal(hb.json.signal.liveBoxes, 1)
  assert.equal(hb.json.signal.creatorOnline, true)

  // anonymous viewer cannot claim creator
  const v = await call('POST', '/api/boxes/heartbeat', { reelId: reel.slug, clientId: 'viewer-tab-1', role: 'creator', route: 'cafe-relay', downBytes: 1000 }, null)
  assert.equal(v.json.signal.liveBoxes, 2)
  assert.equal(v.json.signal.routes.cafeRelay, 1)

  // cumulative counters â†’ deltas on the member
  await call('POST', '/api/boxes/heartbeat', { reelId: reel.id, clientId: 'creator-tab-1', role: 'creator', route: 'home-p2p', upBytes: 7_000_000, downBytes: 0 })
  const me = await call('GET', '/api/me')
  assert.equal(me.json.member.bytesUp, 7_000_000)

  // sign off removes the box
  await call('POST', '/api/boxes/sign-off', { reelId: reel.id, clientId: 'viewer-tab-1' }, null)
  const after = await call('GET', `/api/reels/${reel.slug}`, null, null)
  assert.equal(after.json.reel.signal.liveBoxes, 1)

  // ping creator
  const p1 = await call('POST', `/api/reels/${reel.id}/spin-requests`, { clientId: 'viewer-tab-2' }, null)
  assert.equal(p1.status, 201)
  const p2 = await call('POST', `/api/reels/${reel.id}/spin-requests`, { clientId: 'viewer-tab-2' }, null)
  assert.equal(p2.json.duplicate, true)
  const me2 = await call('GET', '/api/me')
  assert.equal(me2.json.spinRequests[0].requests, 1)
  await call('POST', '/api/me/spin-requests/ack', {})
  const me3 = await call('GET', '/api/me')
  assert.equal(me3.json.spinRequests.length, 0)

  // profile
  const prof = await call('GET', '/api/members/test_deck', null, null)
  assert.equal(prof.json.reels.length, 1)

  // only creator can delete
  const del = await call('DELETE', `/api/reels/${reel.id}`)
  assert.equal(del.status, 200)
})

test('unknown API routes 404 with JSON', async () => {
  const r = await call('GET', '/api/nope', null, null)
  assert.equal(r.status, 404)
  assert.ok(r.json.error)
})
