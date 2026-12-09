// Demo / Simulated Signal Mode: lets anyone preview the whole experience
// locally — routes, telemetry, Dead Air — without real peers or a relay.

import { hashString } from './format.js'

export const SCENARIOS = {
  home: { label: 'Home Wi-Fi', network: 'home', blurb: 'Open network: decks connect directly.' },
  cafe: { label: 'Cafe Wi-Fi', network: 'cafe', blurb: 'Symmetric NAT + UDP blocked: TLS relay on 443.' },
  captive: { label: 'Airport Captive Portal', network: 'locked', blurb: 'Only HTTPS gets out: Jukebox mirrors only.' },
  deadair: { label: 'Nobody Home', network: 'home', blurb: 'Every box is offline. Enjoy the color bars.' }
}

/** Deterministic fake box count for a reel, so the guide looks alive in demo mode. */
export function demoBoxes (reel, scenario) {
  if (scenario === 'deadair') return 0
  const h = hashString(reel.id)
  const n = [0, 1, 2, 4, 4, 6, 9, 3][h % 8]
  return n
}

export function demoRoute (reel, scenario) {
  const boxes = demoBoxes(reel, scenario)
  const jukebox = reel.jukeboxSlot !== 'none'
  if (scenario === 'captive') return jukebox ? 'jukebox-https' : 'dead-air'
  if (boxes === 0) return jukebox ? 'jukebox-https' : 'dead-air'
  return scenario === 'cafe' ? 'cafe-relay' : 'home-p2p'
}

/** Random-walk telemetry generator. */
export function makeTelemetrySim (reel, scenario) {
  const route = demoRoute(reel, scenario)
  const base = { 'home-p2p': 2.4e6, 'cafe-relay': 0.9e6, 'jukebox-https': 1.4e6, 'dead-air': 0 }[route] || 0
  let down = base
  let up = route === 'home-p2p' ? base * 0.4 : route === 'cafe-relay' ? base * 0.15 : 0
  let downloaded = 0
  let uploaded = 0
  const size = reel.sizeBytes || 200e6
  return {
    route,
    tick () {
      if (route === 'dead-air') return { route, peers: 0, downloadSpeed: 0, uploadSpeed: 0, downloaded: 0, uploaded: 0, progress: 0 }
      down = Math.max(base * 0.3, Math.min(base * 1.8, down + (Math.random() - 0.5) * base * 0.35))
      up = Math.max(0, up + (Math.random() - 0.5) * base * 0.1)
      downloaded = Math.min(size, downloaded + down)
      uploaded += up
      const done = downloaded >= size
      return {
        route,
        peers: route === 'jukebox-https' ? 0 : demoBoxes(reel, scenario),
        webSeeds: route === 'jukebox-https' ? 1 : 0,
        downloadSpeed: done ? 0 : down,
        uploadSpeed: up,
        downloaded,
        uploaded,
        progress: downloaded / size
      }
    }
  }
}

/**
 * A generated "broadcast" for demo playback: an animated test card drawn to a
 * canvas and captured as a MediaStream. No video files ship with the app.
 */
export function createTestPatternStream (title, { width = 960, height = 540, fps = 30 } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  const start = performance.now()
  let raf = 0
  let paused = false

  const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']
  const draw = () => {
    const t = (performance.now() - start) / 1000
    // background gradient sweep
    const g = ctx.createLinearGradient(0, 0, width, height)
    const hue = (t * 12) % 360
    g.addColorStop(0, `hsl(${hue}, 35%, 10%)`)
    g.addColorStop(1, `hsl(${(hue + 60) % 360}, 45%, 6%)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width, height)

    // bouncing color bars strip
    const stripY = height * 0.62
    const bw = width / bars.length
    bars.forEach((c, i) => {
      ctx.fillStyle = c
      const wob = Math.sin(t * 2 + i) * 6
      ctx.fillRect(i * bw, stripY + wob, bw + 1, 40)
    })

    // rotating reels
    for (const [cx, dir] of [[width * 0.36, 1], [width * 0.64, 1]]) {
      ctx.save()
      ctx.translate(cx, height * 0.36)
      ctx.rotate(t * 2.2 * dir)
      ctx.strokeStyle = '#FFB000'
      ctx.lineWidth = 6
      ctx.beginPath(); ctx.arc(0, 0, 58, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#00E5FF'
      for (let k = 0; k < 6; k++) {
        ctx.rotate(Math.PI / 3)
        ctx.fillRect(-4, 14, 8, 30)
      }
      ctx.restore()
    }

    // title + timecode
    ctx.fillStyle = '#F1F5F9'
    ctx.font = '700 34px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(title.slice(0, 42), width / 2, height * 0.83)
    ctx.font = '500 20px "JetBrains Mono", monospace'
    ctx.fillStyle = '#FFB000'
    const tc = new Date(t * 1000).toISOString().substr(11, 8)
    ctx.fillText(`SIMULATED SIGNAL  •  CH 03  •  ${tc}`, width / 2, height * 0.91)

    // REC dot
    if (Math.floor(t * 2) % 2 === 0) {
      ctx.fillStyle = '#FF3B5C'
      ctx.beginPath(); ctx.arc(46, 44, 10, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = '#F1F5F9'
    ctx.textAlign = 'left'
    ctx.font = '700 22px "JetBrains Mono", monospace'
    ctx.fillText('PLAY ▶', 66, 52)

    // static noise sprinkles
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`
      ctx.fillRect(Math.random() * width, Math.random() * height, 2, 1)
    }
    if (!paused) raf = requestAnimationFrame(draw)
  }
  draw()
  const stream = canvas.captureStream(fps)
  return {
    stream,
    pause () { paused = true; cancelAnimationFrame(raf) },
    resume () { if (paused) { paused = false; draw() } },
    stop () { paused = true; cancelAnimationFrame(raf); stream.getTracks().forEach(tr => tr.stop()) }
  }
}
