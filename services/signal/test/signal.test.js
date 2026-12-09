import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { createSignalServer } from '../src/server.js'

let server, port

const bin = s => Buffer.from(s.padEnd(20, '_').slice(0, 20)).toString('binary')
const INFO = bin('reel-info-hash-0001')

function connect () {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`)
  const queue = []
  const waiters = []
  ws.on('message', d => {
    const msg = JSON.parse(d.toString())
    const w = waiters.shift()
    w ? w(msg) : queue.push(msg)
  })
  return {
    ws,
    open: () => new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) }),
    send: obj => ws.send(JSON.stringify(obj)),
    next: () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiters.push(resolve))
  }
}

before(async () => {
  server = createSignalServer({ allowedOrigins: [] })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  port = server.http.address().port
})
after(() => new Promise(resolve => server.close(resolve)))

test('health endpoint (no public stats page)', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/health`)
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.ok, true)
  const stats = await fetch(`http://127.0.0.1:${port}/stats`)
  assert.equal(stats.status, 404)
})

test('introduces two decks: offer forwarded, answer returned', async () => {
  const a = connect(); const b = connect()
  await Promise.all([a.open(), b.open()])

  a.send({ action: 'announce', info_hash: INFO, peer_id: bin('deck-A'), numwant: 5, uploaded: 0, downloaded: 0, left: 0, event: 'started', offers: [] })
  const ackA = await a.next()
  assert.equal(ackA.action, 'announce')
  assert.equal(ackA.complete, 1)

  const offerId = bin('offer-1')
  b.send({ action: 'announce', info_hash: INFO, peer_id: bin('deck-B'), numwant: 5, uploaded: 0, downloaded: 0, left: 100, event: 'started', offers: [{ offer: { type: 'offer', sdp: 'v=0 fake' }, offer_id: offerId }] })

  const forwarded = await a.next()
  assert.equal(forwarded.offer.sdp, 'v=0 fake')
  assert.equal(forwarded.offer_id, offerId)
  assert.equal(forwarded.peer_id, bin('deck-B'))

  const ackB = await b.next()
  assert.equal(ackB.action, 'announce')

  a.send({ action: 'announce', info_hash: INFO, peer_id: bin('deck-A'), to_peer_id: bin('deck-B'), answer: { type: 'answer', sdp: 'v=0 answer' }, offer_id: offerId })
  const answer = await b.next()
  assert.equal(answer.answer.sdp, 'v=0 answer')
  assert.equal(answer.peer_id, bin('deck-A'))

  const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json()
  assert.equal(h.reels, 1)
  assert.equal(h.activeDecks, 2)
  a.ws.close(); b.ws.close()
})

test('keepalive: pings live sockets, drops sockets that stop answering', { timeout: 10_000 }, async () => {
  const s = createSignalServer({ allowedOrigins: [], pingInterval: 100 })
  await new Promise(resolve => s.listen(0, '127.0.0.1', resolve))
  const url = `ws://127.0.0.1:${s.http.address().port}`
  try {
    const alive = new WebSocket(url)
    const dead = new WebSocket(url)
    await Promise.all([alive, dead].map(ws => new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })))
    let pings = 0
    alive.on('ping', () => { pings++ })
    // A frozen deck: it stops reading, so it never answers a ping.
    dead._socket.pause()
    const deadGone = new Promise(resolve => {
      const t = setInterval(() => { if (s.openSockets() === 1) { clearInterval(t); resolve() } }, 20)
    })
    await deadGone
    dead.terminate()
    await new Promise(resolve => setTimeout(resolve, 350))
    assert.ok(pings >= 2, `live socket got ${pings} pings`)
    assert.equal(alive.readyState, WebSocket.OPEN)
    alive.close()
  } finally {
    await new Promise(resolve => s.close(resolve))
  }
})
