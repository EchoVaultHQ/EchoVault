// Finds the library rows that a playlist file or a backup talks about.
const nfc = (s) => String(s ?? "").normalize("NFC")
const fold = (s) => nfc(s).trim().toLowerCase()
const key = (r) => (r.title && r.artist ? `${fold(r.artist)}\n${fold(r.title)}` : null)

/** refs: {path?, hash?, title?, artist?, duration?}. Order is kept. */
export function matchTracks(db, refs) {
  const rows = db.prepare("SELECT id, file_path, content_hash, title, artist, duration, shadowed_by FROM tracks").all()
  const byPath = new Map()
  const byHash = new Map()
  const byName = new Map()
  const shown = new Map()
  for (const row of rows) {
    shown.set(row.id, row.shadowed_by ?? row.id)
    if (row.file_path) byPath.set(nfc(row.file_path), row.id)
    if (row.content_hash) byHash.set(row.content_hash, row.id)
    const name = key(row)
    if (name && !row.shadowed_by) byName.set(name, [...(byName.get(name) ?? []), row])
  }
  for (const copy of db.prepare("SELECT track_id, file_path FROM track_locations").all()) {
    byPath.set(nfc(copy.file_path), copy.track_id)
  }

  function byTags(ref) {
    const found = (byName.get(key(ref)) ?? []).filter(
      (row) => !ref.duration || !row.duration || Math.abs(row.duration - ref.duration) <= 2
    )
    return found.length === 1 ? found[0].id : undefined // a guess between two is worse than none
  }

  const matched = []
  const unmatched = []
  for (const ref of refs) {
    const id = (ref.path && byPath.get(nfc(ref.path))) || (ref.hash && byHash.get(ref.hash)) || byTags(ref)
    if (id) matched.push({ ref, trackId: shown.get(id) })
    else unmatched.push(ref)
  }
  return { matched, unmatched }
}
