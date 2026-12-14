import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url))

export function openDb (path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA busy_timeout = 3000;')
  db.exec(readFileSync(schemaPath, 'utf8'))
  migrate(db)
  return db
}

/** Add columns introduced after a database was first created. */
function migrate (db) {
  const cols = new Set(db.prepare('PRAGMA table_info(reels)').all().map(c => c.name))
  if (!cols.has('allow_save')) db.exec('ALTER TABLE reels ADD COLUMN allow_save INTEGER NOT NULL DEFAULT 1')
  const boxCols = new Set(db.prepare('PRAGMA table_info(boxes)').all().map(c => c.name))
  // 1 = this box holds the whole video (counts as a full copy for the shelf).
  if (!boxCols.has('complete')) db.exec('ALTER TABLE boxes ADD COLUMN complete INTEGER NOT NULL DEFAULT 0')
}

/** Run fn inside a transaction. */
export function tx (db, fn) {
  db.exec('BEGIN')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
