// The P2P engine (through its uint8-util dependency) calls the new built-in
// Uint8Array hex/base64 methods directly. They only exist in recent browsers
// (Safari 18.2+, Chrome 140+, Firefox 133+). On older ones, such as iPhones on
// iOS 17, the engine failed with "toHex is not a function" and the video never
// started. These small fallbacks fill the gap and do nothing where the methods exist.

// Record whether this browser can really write files to its private storage
// (OPFS). Must be checked here, before the engine loads, because the engine
// installs its own stand-in that does not work on iOS 17 Safari.
globalThis.__sbsNativeFileWrite = !!globalThis.FileSystemFileHandle?.prototype?.createWritable

const U8 = Uint8Array
const HEX = '0123456789abcdef'

if (!U8.prototype.toHex) {
  Object.defineProperty(U8.prototype, 'toHex', {
    configurable: true,
    writable: true,
    value: function toHex () {
      let s = ''
      for (let i = 0; i < this.length; i++) s += HEX[this[i] >> 4] + HEX[this[i] & 15]
      return s
    }
  })
}

if (!U8.fromHex) {
  Object.defineProperty(U8, 'fromHex', {
    configurable: true,
    writable: true,
    value: function fromHex (str) {
      if (typeof str !== 'string' || str.length % 2 || /[^0-9a-f]/i.test(str)) throw new SyntaxError('Invalid hex string')
      const out = new U8(str.length / 2)
      for (let i = 0; i < out.length; i++) out[i] = parseInt(str.substr(i * 2, 2), 16)
      return out
    }
  })
}

if (!U8.prototype.toBase64) {
  Object.defineProperty(U8.prototype, 'toBase64', {
    configurable: true,
    writable: true,
    value: function toBase64 (opts = {}) {
      let s = ''
      for (let i = 0; i < this.length; i += 0x8000) s += String.fromCharCode.apply(null, this.subarray(i, i + 0x8000))
      let b = btoa(s)
      if (opts.alphabet === 'base64url') b = b.replace(/\+/g, '-').replace(/\//g, '_')
      if (opts.omitPadding) b = b.replace(/=+$/, '')
      return b
    }
  })
}

if (!U8.fromBase64) {
  Object.defineProperty(U8, 'fromBase64', {
    configurable: true,
    writable: true,
    value: function fromBase64 (str, opts = {}) {
      let s = String(str).replace(/\s+/g, '')
      if (opts.alphabet === 'base64url') s = s.replace(/-/g, '+').replace(/_/g, '/')
      while (s.length % 4) s += '='
      const bin = atob(s)
      const out = new U8(bin.length)
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
      return out
    }
  })
}
