import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { createReadStream, statSync, existsSync, readFileSync } from 'node:fs'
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

async function newDeck (browser, { oldBrowser = false } = {}) {
  const context = await browser.newContext()
  // Act like an older browser (e.g. an iPhone on iOS 17) that lacks the new
  // built-in Uint8Array hex/base64 methods the P2P engine relies on...
  if (oldBrowser) {
    await context.addInitScript(() => {
      delete Uint8Array.prototype.toHex; delete Uint8Array.prototype.toBase64
      delete Uint8Array.fromHex; delete Uint8Array.fromBase64
      // ...and has no working file storage writes (iOS 17 Safari).
      if (globalThis.FileSystemFileHandle) delete FileSystemFileHandle.prototype.createWritable
    })
  }
  // Real decks, not the simulated signal.
  await context.addInitScript(() => localStorage.setItem('sbs.demoMode', 'false'))
  const page = await context.newPage()
  page.on('pageerror', err => console.log('[pageerror]', err.message))
  if (process.env.E2E_DEBUG) page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 200)) })
  return { context, page }
}

/** The whole share flow a first-time visitor sees: one button, pick a file, type a name, share. */
async function shareVideo (page, file, { name, title, mirror } = {}) {
  if (!page.url().startsWith('http')) await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: /Share a video/ }).click()
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(typeof file === 'string' ? join(FIXTURES, file) : file)
  const shareBtn = page.getByRole('button', { name: 'Share it' })
  await expect(shareBtn.or(page.getByText("This video can't be shared")).first()).toBeVisible({ timeout: 120_000 })
  if (!(await shareBtn.count())) throw new Error('Video rejected: ' + await page.getByRole('dialog').innerText())
  if (title) await page.locator('#reel-title').fill(title)
  if (name && await page.locator('#your-name').count()) await page.locator('#your-name').fill(name)
  if (mirror) {
    await page.getByText('More options').click()
    await page.locator('#ws-url').fill(mirror)
  }
  await shareBtn.click()
  const live = page.getByRole('dialog', { name: 'On the Air' })
  const failed = page.getByTestId('drop-error')
  await expect(live.or(failed).first()).toBeVisible({ timeout: 60_000 })
  if (await failed.count()) throw new Error('Sharing failed: ' + (await failed.allTextContents()).join(' | '))
  const href = await page.getByRole('link', { name: 'Watch it' }).getAttribute('href')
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
  // Both decks run as "older browsers", so this also covers iPhones on iOS 17.
  const creator = await newDeck(browser, { oldBrowser: true })
  const viewer = await newDeck(browser, { oldBrowser: true })
  try {
    const watch = await shareVideo(creator.page, 'test-reel.mp4', { name: `E2E Creator ${run}`, title: `E2E Direct ${run}` })

    await viewer.page.goto(watch)
    await expect.poll(() => videoTime(viewer.page), { timeout: 60_000 }).toBeGreaterThan(1)
    await expect(viewer.page.getByTestId('route-badge').first()).toHaveAttribute('data-route', 'home-p2p', { timeout: 40_000 })
    await expect(viewer.page.getByTestId('deck-status')).toContainText('straight from')

    // Once the whole video has loaded, the viewer can save it to their device.
    const save = viewer.page.getByTestId('save-video')
    await expect(save).toBeEnabled({ timeout: 60_000 })
    const [download] = await Promise.all([viewer.page.waitForEvent('download'), save.click()])
    expect(download.suggestedFilename()).toMatch(/^E2E Direct .*\.mp4$/)

    // The old-TV lines can be switched off, and stay off after a reload.
    await expect(viewer.page.locator('.scanlines')).toHaveCount(1)
    await viewer.page.getByTestId('lines-toggle').click({ force: true })
    await expect(viewer.page.locator('.scanlines')).toHaveCount(0)
    expect(await viewer.page.evaluate(() => localStorage.getItem('sbs.scanlines'))).toBe('off')

    // Older browsers keep the creator's private copy in IndexedDB instead.
    await expect.poll(() => creator.page.evaluate(() => new Promise(resolve => {
      const r = indexedDB.open('sbs-copies'); r.onerror = () => resolve(-1)
      r.onsuccess = () => { try { const c = r.result.transaction('copies').objectStore('copies').count(); c.onsuccess = () => resolve(c.result) } catch { resolve(0) } }
    })), { timeout: 20_000 }).toBe(1)

    // The creator's "on the air" panel counts the viewer.
    await expect(creator.page.getByTestId('watching-now')).toContainText('1 person watching', { timeout: 30_000 })
  } finally {
    await viewer.context.close()
    await creator.context.close()
  }
})

test('Tier 3: with the creator offline, a Jukebox mirror keeps the reel on air', async ({ browser }) => {
  const mirror = await startMirror()
  const creator = await newDeck(browser)
  try {
    const watch = await shareVideo(creator.page, 'test-reel-b.mp4', {
      name: `E2E Jukebox ${run}`,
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
  // Page through the list: the dev database keeps every reel earlier runs shared.
  let reel
  for (let offset = 0; !reel; offset += 200) {
    const { reels } = await (await viewer.page.request.get(`/api/reels?limit=200&offset=${offset}`)).json()
    if (!reels.length) break
    reel = reels.find(r => r.isDemo && r.jukeboxSlot === 'none')
  }
  expect(reel, 'a demo reel with no always-on copy').toBeTruthy()
  await viewer.page.goto(`/watch/${reel.slug}`)
  await expect(viewer.page.getByText('Technical Difficulties')).toBeVisible({ timeout: 30_000 })
  // The creator is pinged automatically: nothing to click.
  await expect(viewer.page.getByTestId('creator-pinged')).toContainText('We let', { timeout: 10_000 })
  await viewer.context.close()
})

test('Offline videos: they come back by themselves after a reload, or with one button', async ({ browser }) => {
  const creator = await newDeck(browser)
  try {
    await shareVideo(creator.page, 'test-reel-c.mp4', { name: `E2E Return ${run}`, title: `E2E Return ${run}` })
    await creator.page.getByRole('button', { name: 'Done' }).click()

    // The site keeps a private copy, so after a reload the video comes back by itself.
    const copies = () => creator.page.evaluate(async () => {
      try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('my-videos'); let n = 0; for await (const _ of d.keys()) n++; return n } catch { return 0 } // eslint-disable-line no-unused-vars
    })
    await expect.poll(copies, { timeout: 20_000 }).toBe(1)
    await creator.page.reload()
    await expect(creator.page.getByRole('banner')).toContainText('Sharing 1 video', { timeout: 30_000 })
    await expect(creator.page.getByTestId('offline-banner')).toHaveCount(0)

    // Without the copy (e.g. storage cleared), one button and the file picker.
    // The server's own copy (the Station Shelf) would keep the video playing,
    // and then there is nothing to ask about: take it off the shelf first.
    await creator.page.evaluate(async (title) => {
      const auth = { authorization: `Bearer ${localStorage.getItem('sbs.memberToken')}` }
      const { member } = await (await fetch('/api/me', { headers: auth })).json()
      const { reels } = await (await fetch(`/api/members/${member.handle}`, { headers: auth })).json()
      const reel = reels.find(r => r.title === title)
      await fetch(`/api/reels/${reel.id}/shelf`, { method: 'DELETE', headers: auth })
    }, `E2E Return ${run}`)
    await creator.page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry('my-videos', { recursive: true }))
    await creator.page.reload() // the tab that was playing the video is gone
    const banner = creator.page.getByTestId('offline-banner')
    await expect(banner).toContainText('is offline', { timeout: 30_000 })

    const chooser = creator.page.waitForEvent('filechooser')
    await banner.getByRole('button', { name: /back online/ }).click()
    await (await chooser).setFiles(join(FIXTURES, 'test-reel-c.mp4'))
    await expect(banner).toBeHidden({ timeout: 30_000 })
    await expect(creator.page.getByRole('banner')).toContainText('Sharing 1 video')
  } finally {
    await creator.context.close()
  }
})

test('Remove: two taps on My videos, no browser dialog needed', async ({ browser }) => {
  const deck = await newDeck(browser, { oldBrowser: true })
  try {
    let dialogs = 0
    deck.page.on('dialog', d => { dialogs++; d.dismiss() }) // a blocked confirm() acts like "Cancel"
    const title = `E2E Remove ${run}`
    // A renamed copy, so it isn't "already shared" by another test in this run.
    const file = { name: `remove-me-${run}.mp4`, mimeType: 'video/mp4', buffer: readFileSync(join(FIXTURES, 'test-reel.mp4')) }
    await shareVideo(deck.page, file, { name: `E2E Remover ${run}`, title })
    await deck.page.keyboard.press('Escape')
    await deck.page.getByRole('banner').getByTitle('Your videos').click()
    const row = deck.page.locator('.card', { hasText: title })
    await row.getByTestId('remove-reel').click()
    await expect(row.getByTestId('remove-reel')).toHaveText('Tap again to remove')
    await row.getByTestId('remove-reel').click()
    await expect(deck.page.getByText(`Removed "${title}".`)).toBeVisible({ timeout: 10_000 })
    await expect(row).toHaveCount(0, { timeout: 10_000 })
    expect(dialogs).toBe(0)
  } finally {
    await deck.context.close()
  }
})

for (const [file, label] of [['iphone-clip.mov', 'an iPhone .mov (H.264)'], ['other-format.webm', 'a VP9/Opus WebM']]) {
  test(`Any video: ${label} is converted in the browser and plays for a viewer`, async ({ browser }) => {
    const creator = await newDeck(browser)
    const viewer = await newDeck(browser)
    try {
      const watch = await shareVideo(creator.page, file, { name: `E2E Converter ${run}`, title: `E2E Convert ${file} ${run}` })
      await expect(creator.page.getByTestId('save-converted')).toBeVisible()
      await viewer.page.goto(watch)
      try {
        await expect.poll(() => videoTime(viewer.page), { timeout: 60_000 }).toBeGreaterThan(1)
      } catch (err) {
        console.log('[viewer]', await viewer.page.evaluate(() => { const v = document.querySelector('video'); return JSON.stringify({ rs: v?.readyState, ns: v?.networkState, err: v?.error?.message || v?.error?.code, status: document.querySelector('[data-testid=deck-status]')?.innerText }) }))
        throw err
      }
    } finally {
      await viewer.context.close()
      await creator.context.close()
    }
  })
}

test('Any video: a phone that refuses big encoder settings still converts (smaller size)', async ({ browser }) => {
  const creator = await newDeck(browser)
  // Act like a phone whose H.264 encoder rejects anything wider than 1000 px.
  await creator.context.addInitScript(() => {
    const big = c => (c?.width || 0) > 1000
    const isSup = VideoEncoder.isConfigSupported.bind(VideoEncoder)
    VideoEncoder.isConfigSupported = async c => big(c) ? { supported: false, config: c } : isSup(c)
    const cfg = VideoEncoder.prototype.configure
    VideoEncoder.prototype.configure = function (c) {
      if (big(c)) throw new DOMException('This specific encoder configuration is not supported in this environment.', 'NotSupportedError')
      return cfg.call(this, c)
    }
  })
  try {
    await shareVideo(creator.page, 'other-format.webm', { name: `E2E Small ${run}`, title: `E2E Small encoder ${run}` })
    await creator.page.getByRole('button', { name: 'Done' }).click()
  } finally {
    await creator.context.close()
  }
})

test('Site update: a tab from an older build reloads itself instead of failing', async ({ browser }) => {
  const deck = await newDeck(browser)
  try {
    await deck.page.goto('/')
    // Simulate a deploy: the converter file this tab knows about is gone (404).
    let gone = true
    await deck.page.route(/\/(assets|src\/lib)\/convert[^/]*\.js/, route => gone ? route.fulfill({ status: 404, body: 'not found' }) : route.continue())
    await deck.page.getByRole('banner').getByRole('button', { name: /Share a video/ }).click()
    const reloaded = deck.page.waitForEvent('load')
    await deck.page.getByRole('dialog').locator('input[type=file]').setInputFiles(join(FIXTURES, 'iphone-clip.mov'))
    await reloaded
    gone = false
    await expect(deck.page.getByText('The site was just updated')).toBeVisible({ timeout: 15_000 })
  } finally {
    await deck.context.close()
  }
})
