// ALTER TABLE ... ADD COLUMN is not idempotent in SQLite, and CREATE TABLE IF
// NOT EXISTS won't add columns to an existing table, so each migration runs
// and tolerates "duplicate column".
export function addColumnIfMissing(db, ddl) {
  try {
    db.exec(ddl)
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }
}

// NULL = never probed; 0 = probed but the file didn't say.
export const AUDIO_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN bitDepth INTEGER",
  "ALTER TABLE tracks ADD COLUMN sampleRate INTEGER",
  "ALTER TABLE tracks ADD COLUMN bitrate INTEGER",
]
