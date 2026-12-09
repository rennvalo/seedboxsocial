import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { createReadStream, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES = process.env.FIXTURES_DIR || '/fixtures'
const MIRROR_PORT = Number(process.env.MIRROR_PORT || 4700)
const run = Date.now().toString(36).slice(-5)

/** Minimal HTTPS-mirror stand-in: static files with Range + CORS (what a Jukebox slot serves). */
function startMirror () {
  const server = createServer((req, res) => {
    res.setHeader('access-control-allow-origin', '*')
    // The P2P engine's web-seed requests send Range + Cache-Control, so a mirror must allow both.
    res.setHeader('access-control-allow-headers', 'range, cache-control')
    res.setHeader('access-control-expose-headers', 'content-range, content-length, accept-ranges')
    if (req.method === 'OPTIONS') return res.end()
    const file = join(FIXTURES, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, ''))
    if (!existsSync(file)) { res.statusCode = 404; return res.end() }
    const size = statSync(file).size
    res.setHeader('accept-ranges', 'bytes')
    res.setHeader('content-type', 'video/mp4')
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
    if (m) {
      const start = Number(m[1])
      const end = m[2] ? Number(m[2]) : size - 1
      res.statusCode = 206
      res.setHeader('content-range', `bytes ${start}-${end}/${size}`)
      res.setHeader('content-length', end - start + 1)
      return createReadStream(file, { start, end }).pipe(res)
    }
    res.setHeader('content-length', size)
    createReadStream(file).pipe(res)
  })
  return new Promise(resolve => server.listen(MIRROR_PORT, '0.0.0.0', () => resolve(server)))
}

async function newDeck (browser) {
  const context = await browser.newContext()
  // Real decks, not the simulated signal.
  await context.addInitScript(() => localStorage.setItem('sbs.demoMode', 'false'))
  const page = await context.newPage()
  page.on('pageerror', err => console.log('[pageerror]', err.message))
  return { context, page }
}

async function joinClub (page, handle) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get a Member Card' }).click()
  await page.locator('#handle').fill(handle)
  await page.getByRole('button', { name: /Laminate my card/ }).click()
  await expect(page.getByRole('link', { name: new RegExp(`@${handle}`) })).toBeVisible()
}

async function dropReel (page, file, { title, mirror } = {}) {
  await page.getByRole('banner').getByRole('button', { name: /Drop a Reel/ }).click()
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(join(FIXTURES, file))
  await expect(page.getByText('Web-ready: H.264 + AAC')).toBeVisible()
  if (title) await page.locator('#reel-title').fill(title)
  if (mirror) {
    await page.locator('label[for=jukebox]').click()
    await page.locator('#ws-url').fill(mirror)
  }
  await page.getByRole('button', { name: /Spin the Reel/ }).click()
  const onAir = page.getByRole('dialog', { name: 'On Air' })
  const failed = page.getByTestId('drop-error')
  await expect(onAir.or(failed).first()).toBeVisible({ timeout: 60_000 })
  if (await failed.count()) throw new Error('Drop a Reel failed: ' + (await failed.allTextContents()).join(' | '))
  const href = await page.getByRole('link', { name: 'Open the Deck' }).getAttribute('href')
  expect(href).toMatch(/^\/watch\//)
  return href
}

const videoTime = page => page.evaluate(() => document.querySelector('video')?.currentTime || 0)

test('network-safe page title', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/SeedBoxSocial/)
  expect(await page.title()).not.toMatch(/torrent|pirate|leech|tracker|warez/i)
})

test('Tier 1: creator spins a reel, a second deck streams it directly', async ({ browser }) => {
  const creator = await newDeck(browser)
  const viewer = await newDeck(browser)
  try {
    await joinClub(creator.page, `e2e_c_${run}`)
    const watch = await dropReel(creator.page, 'test-reel.mp4', { title: `E2E Direct ${run}` })

    await viewer.page.goto(watch)
    await expect.poll(() => videoTime(viewer.page), { timeout: 60_000 }).toBeGreaterThan(1)
    // The telemetry bar's badge, not the "how this reel reaches you" legend.
    await expect(viewer.page.getByTestId('route-badge').first()).toHaveAttribute('data-route', 'home-p2p', { timeout: 40_000 })

    // Creator's On Air panel sees the viewer deck connect.
    await expect(creator.page.getByText(/deck-[0-9a-f]{4,}/)).toBeVisible({ timeout: 30_000 })
  } finally {
    await viewer.context.close()
    await creator.context.close()
  }
})

test('Tier 3: with the creator offline, a Jukebox mirror keeps the reel on air', async ({ browser }) => {
  const mirror = await startMirror()
  const creator = await newDeck(browser)
  try {
    await joinClub(creator.page, `e2e_j_${run}`)
    const watch = await dropReel(creator.page, 'test-reel-b.mp4', {
      title: `E2E Jukebox ${run}`,
      mirror: `http://localhost:${MIRROR_PORT}/test-reel-b.mp4`
    })
    await creator.context.close() // laptop lid closed

    const viewer = await newDeck(browser)
    if (process.env.E2E_DEBUG) {
      viewer.page.on('console', m => console.log('[viewer]', m.type(), m.text()))
      mirror.on('request', req => console.log('[mirror]', req.method, req.url, req.headers.range || ''))
      setTimeout(async () => console.log('[boxes]', JSON.stringify(await viewer.page.evaluate(() => window.__seedbox?.boxes()).catch(e => e.message))), 15_000)
    }
    await viewer.page.goto(watch)
    await expect.poll(() => videoTime(viewer.page), { timeout: 60_000 }).toBeGreaterThan(1)
    await expect(viewer.page.getByTestId('route-badge').first()).toHaveAttribute('data-route', 'jukebox-https', { timeout: 40_000 })
    await viewer.context.close()
  } finally {
    mirror.close()
  }
})

test('Tier 2: time-limited relay credentials are accepted by coturn', async ({ page }) => {
  await page.goto('/')
  const cfg = await (await page.request.get('/api/network-check')).json()
  test.skip(!cfg.turnConfigured, 'Relay not configured: run with --profile relay and TURN_URLS set')
  const turn = cfg.iceServers.find(s => s.username)
  const relayType = await page.evaluate(async (server) => {
    const pc = new RTCPeerConnection({ iceServers: [server], iceTransportPolicy: 'relay' })
    pc.createDataChannel('x')
    const found = new Promise(resolve => {
      pc.onicecandidate = e => { if (!e.candidate) resolve(null); else if (e.candidate.type === 'relay') resolve(e.candidate.type) }
      setTimeout(() => resolve(null), 8000)
    })
    await pc.setLocalDescription(await pc.createOffer())
    const r = await found
    pc.close()
    return r
  }, turn)
  expect(relayType).toBe('relay')
})

test('Dead Air: no boxes and no Jukebox shows color bars and a ping button', async ({ browser }) => {
  const viewer = await newDeck(browser)
  const res = await viewer.page.request.get('/api/reels')
  const reel = (await res.json()).reels.find(r => r.isDemo && r.jukeboxSlot === 'none')
  await viewer.page.goto(`/watch/${reel.slug}`)
  await expect(viewer.page.getByText('Technical Difficulties')).toBeVisible({ timeout: 30_000 })
  await viewer.page.getByRole('button', { name: /Ping Creator to Spin Up/ }).click()
  await expect(viewer.page.getByText(new RegExp(`Pinged @${reel.creator.handle}|Already rang`))).toBeVisible()
  await viewer.context.close()
})
