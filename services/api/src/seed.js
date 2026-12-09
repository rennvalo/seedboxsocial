import { createHash, randomUUID, randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { buildMagnet } from './magnet.js'
import { loadConfig } from './config.js'
import { openDb, tx } from './db.js'

// Demo listings so the Broadcast Guide is never empty on first boot.
// These reels have no real video behind them: in Demo / Simulated Signal Mode
// the deck plays a generated test-pattern broadcast; in live mode they show
// Dead Air (or the Jukebox notice), which is exactly what a real empty reel does.

const DEMO_MEMBERS = [
  { handle: 'uncle_vhs', displayName: 'Uncle VHS', up: 9.2e9, down: 1.4e9 },
  { handle: 'minidv_mona', displayName: 'MiniDV Mona', up: 2.1e9, down: 0.9e9 },
  { handle: 'rewind_rick', displayName: 'Be Kind Rick', up: 0.3e9, down: 2.6e9 },
  { handle: 'channel3kid', displayName: 'Channel 3 Kid', up: 1.1e9, down: 1.0e9 }
]

const DEMO_REELS = [
  ['uncle_vhs', 'Backyard Fireworks, July 1997', 'Dad insisted on narrating every single rocket. The dog did not enjoy it.', 'Camcorder', 1384, 'simulated'],
  ['minidv_mona', 'Skate Park Session (Tape 4 of 9)', 'Nobody landed the kickflip. We kept rolling anyway.', 'MiniDV', 612, 'none'],
  ['rewind_rick', 'Grandma\'s 80th — The Speech', 'Twenty-two minutes of toasts and one legendary mic drop.', 'Home Movie', 1322, 'none'],
  ['channel3kid', 'Late Night Public Access Pilot', 'Puppets, a lava lamp, and a call-in segment where nobody called in.', 'VHS Rip', 1745, 'simulated'],
  ['uncle_vhs', 'Road Trip: Every Gas Station in Nevada', 'A documentary about snacks. Mostly about snacks.', 'Camcorder', 2410, 'none'],
  ['minidv_mona', 'Band Practice in the Garage', 'Three chords, two amps, one very patient neighbor.', 'MiniDV', 954, 'simulated'],
  ['channel3kid', 'Weather Report From My Bedroom Window', 'Forecast: cloudy with a chance of tracking errors.', 'VHS Rip', 305, 'none'],
  ['rewind_rick', 'First Snow on Maple Street', 'Taped over a soap opera. You can still hear it in the left channel.', 'Home Movie', 488, 'none']
]

export function seedDemo (db, config) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM reels').get().n
  if (count > 0) return false
  const t0 = Date.now()
  tx(db, () => {
    const ids = {}
    const insM = db.prepare('INSERT OR IGNORE INTO members (id, handle, display_name, token_hash, bytes_up, bytes_down, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const m of DEMO_MEMBERS) {
      const id = randomUUID()
      // Unusable token hash: demo members cannot be signed into.
      insM.run(id, m.handle, m.displayName, 'demo-' + randomBytes(16).toString('hex'), Math.round(m.up), Math.round(m.down), t0)
      ids[m.handle] = db.prepare('SELECT id FROM members WHERE handle = ?').get(m.handle).id
    }
    const insR = db.prepare(`INSERT INTO reels (id, slug, title, description, info_hash, magnet_uri, file_name, size_bytes, duration_sec,
                             format_tag, jukebox_slot, creator_id, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
    DEMO_REELS.forEach(([handle, title, description, tag, dur, jukebox], i) => {
      const infoHash = createHash('sha1').update('seedboxsocial-demo:' + title).digest('hex')
      const fileName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.mp4'
      const slug = `${fileName.replace(/\.mp4$/, '').slice(0, 48)}-${infoHash.slice(0, 6)}`
      const magnet = buildMagnet({ infoHash, name: fileName, announce: [config.publicSignalUrl] })
      const size = Math.round(dur * 1.6e6 / 8 * 1.1)
      insR.run(randomUUID(), slug, title, description, infoHash, magnet, fileName, size, dur, tag, jukebox, ids[handle], t0 - i * 3_600_000 * 7)
    })
  })
  return true
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig()
  const db = openDb(config.dbPath)
  console.log(seedDemo(db, config) ? 'Seeded demo listings.' : 'Database already has reels; nothing to do.')
}
