-- SeedBoxSocial metadata schema (SQLite).
-- No video bytes ever live here: only the "tape label" (the small piece index a
-- browser generated locally) plus titles, tags and live box heartbeats.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS members (
  id            TEXT PRIMARY KEY,
  handle        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  token_hash    TEXT NOT NULL,
  bytes_up      INTEGER NOT NULL DEFAULT 0,   -- lifetime bytes shared from this member's boxes
  bytes_down    INTEGER NOT NULL DEFAULT 0,   -- lifetime bytes received
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reels (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  info_hash     TEXT NOT NULL UNIQUE,          -- 40-char hex, computed in the creator's browser
  magnet_uri    TEXT NOT NULL,
  tape_label    BLOB,                          -- piece index (metadata) so viewers can start without peers
  file_name     TEXT,
  size_bytes    INTEGER,
  duration_sec  REAL,
  format_tag    TEXT NOT NULL CHECK (format_tag IN ('VHS Rip', 'MiniDV', 'Camcorder', 'Home Movie')),
  thumb_data    TEXT,                          -- small JPEG data: URL grabbed from a frame in the browser
  web_seed_url  TEXT,                          -- HTTPS mirror (ws=) for Tier 3 playback
  jukebox_slot  TEXT NOT NULL DEFAULT 'none' CHECK (jukebox_slot IN ('none', 'mirror', 'simulated')),
  allow_save    INTEGER NOT NULL DEFAULT 1,     -- viewers may save the video to their device
  creator_id    TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  is_demo       INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reels_created ON reels (created_at DESC);
CREATE INDEX IF NOT EXISTS reels_creator ON reels (creator_id);

-- One row per browser tab that has a reel loaded ("Live Box" / "Active Deck").
CREATE TABLE IF NOT EXISTS boxes (
  reel_id       TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  client_id     TEXT NOT NULL,
  member_id     TEXT REFERENCES members(id) ON DELETE SET NULL,
  role          TEXT NOT NULL CHECK (role IN ('creator', 'viewer')),
  route         TEXT NOT NULL DEFAULT 'unknown',  -- home-p2p | cafe-relay | jukebox-https | unknown
  spinning      INTEGER NOT NULL DEFAULT 1,       -- 1 = sharing chunks, 0 = watching only
  up_bytes      INTEGER NOT NULL DEFAULT 0,       -- cumulative for this session
  down_bytes    INTEGER NOT NULL DEFAULT 0,
  complete      INTEGER NOT NULL DEFAULT 0,       -- 1 = holds the whole video (a full copy)
  first_seen    INTEGER NOT NULL,
  last_seen     INTEGER NOT NULL,
  PRIMARY KEY (reel_id, client_id)
);
CREATE INDEX IF NOT EXISTS boxes_last_seen ON boxes (last_seen);

-- "Ping Creator to Spin Up" requests from viewers who hit Dead Air.
CREATE TABLE IF NOT EXISTS spin_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reel_id       TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  from_member   TEXT REFERENCES members(id) ON DELETE SET NULL,
  from_client   TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  seen          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS spin_requests_reel ON spin_requests (reel_id, seen);

-- The Station Shelf: the server's own copy of a shared video (a web seed), so
-- it keeps playing after the sharer leaves. Files live in SHELF_DIR named by
-- info hash. Capped by SHELF_MAX_GB; see shelf.js for the eviction rules.
CREATE TABLE IF NOT EXISTS shelf (
  reel_id         TEXT PRIMARY KEY REFERENCES reels(id) ON DELETE CASCADE,
  info_hash       TEXT NOT NULL UNIQUE,
  size_bytes      INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('uploading', 'stored', 'dropped', 'declined')),
  verified_bytes  INTEGER NOT NULL DEFAULT 0,
  reserved_at     INTEGER NOT NULL,
  stored_at       INTEGER,
  last_shared_at  INTEGER NOT NULL,
  last_upload_at  INTEGER,
  dropped_at      INTEGER,
  drop_reason     TEXT
);
CREATE INDEX IF NOT EXISTS shelf_quiet ON shelf (status, last_shared_at);

-- Bytes the server sent from the shelf, per calendar month ('2026-12').
CREATE TABLE IF NOT EXISTS shelf_usage (
  month         TEXT PRIMARY KEY,
  bytes_sent    INTEGER NOT NULL DEFAULT 0
);
