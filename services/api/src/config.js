// Runtime configuration, read once from the environment.
// Every public URL here is intentionally "boring": signal., relay., /api/...
// so DNS and keyword filters on cafe / hotel / campus Wi-Fi have nothing to flag.

const list = (v, fallback = []) =>
  v === undefined || v === '' ? fallback : v.split(',').map(s => s.trim()).filter(Boolean)

const bool = (v, fallback = false) =>
  v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase())

const gb = (v, fallback) => {
  const n = v === undefined || v === '' ? fallback : Number(v)
  return Math.floor((Number.isFinite(n) && n >= 0 ? n : fallback) * 1e9)
}

export function loadConfig (env = process.env) {
  const turnSecret = env.TURN_SECRET || ''
  const shelfMaxBytes = gb(env.SHELF_MAX_GB, 100)
  return {
    port: Number(env.PORT || 4000),
    dbPath: env.DB_PATH || './seedboxsocial.db',
    // Where browsers open their signaling WebSocket. Production: wss://signal.<domain> on 443.
    publicSignalUrl: env.PUBLIC_SIGNAL_URL || 'ws://localhost:4100',
    // Public STUN servers used for Tier 1 (direct P2P) and for the NAT-type probe.
    stunUrls: list(env.STUN_URLS, ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302']),
    // TURN relay URLs. turns:...:443?transport=tcp is the cafe-Wi-Fi workhorse (Tier 2).
    turnUrls: list(env.TURN_URLS, []),
    // Shared with coturn's static-auth-secret (TURN REST API / time-limited credentials).
    turnSecret,
    turnTtlSeconds: Number(env.TURN_TTL_SECONDS || 6 * 60 * 60),
    // A box that has not sent a heartbeat for this long is considered offline.
    boxTtlSeconds: Number(env.BOX_TTL_SECONDS || 45),
    // Allow http:// web seed URLs (handy for local dev mirrors). Keep false in production.
    allowInsecureWebSeeds: bool(env.ALLOW_INSECURE_WEBSEEDS, false),
    // Seed the database with demo reels on first boot.
    seedDemo: bool(env.SEED_DEMO, true),
    trustProxy: bool(env.TRUST_PROXY, false),
    maxTapeLabelBytes: Number(env.MAX_TAPE_LABEL_BYTES || 2 * 1024 * 1024),
    // The Station Shelf: the server's own copies of shared videos, so they keep
    // playing after the sharer leaves. Invisible to members.
    shelf: {
      // SHELF_MAX_GB=0 turns the shelf off: the site works exactly as before.
      enabled: shelfMaxBytes > 0,
      dir: env.SHELF_DIR || './shelf',
      maxBytes: shelfMaxBytes,
      maxVideoBytes: gb(env.SHELF_MAX_VIDEO_GB, 10),
      // Full copies online before a video that is being shared may be dropped.
      safeCopies: Number(env.SHELF_SAFE_COPIES || 3),
      sweepMinutes: Number(env.SHELF_SWEEP_MINUTES || 10),
      stallMinutes: Number(env.SHELF_STALL_MINUTES || 30),
      // Bandwidth the server spends sending its copies (megabits per second).
      maxMbps: Number(env.SHELF_MAX_MBPS || 100),
      viewerMaxMbps: Number(env.SHELF_VIEWER_MAX_MBPS || 30),
      // Data the server may send per calendar month; 0 = no limit.
      monthlyBytes: gb(env.SHELF_MONTHLY_GB, 0)
    }
  }
}
