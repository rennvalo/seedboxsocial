// Copies the streaming service worker shipped with the P2P library into public/
// under a neutral name. The worker turns locally-received chunks into a normal
// <video src> stream; its URLs never leave the browser.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const pkgDir = dirname(require.resolve('webtorrent/package.json'))
mkdirSync('public', { recursive: true })
copyFileSync(join(pkgDir, 'dist', 'sw.min.js'), join('public', 'deck-worker.js'))
console.log('deck-worker.js ready')
