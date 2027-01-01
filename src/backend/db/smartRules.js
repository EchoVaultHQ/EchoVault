// Smart playlists and mixes: rules to SQL over `tracks`. Field names, operators
// and sort orders come only from the tables below; every value is bound.

const like = (value) => String(value).replace(/[\\%_]/g, "\\$&")
const LIKE = "LIKE ? ESCAPE '\\'"

const number = (value) => {
  const n = Number(value)
  if (String(value).trim() === "" || !Number.isFinite(n)) throw new Error("a rule needs a number")
  return n
}

const textOps = (column) => ({
  is: (v) => [`LOWER(COALESCE(${column}, '')) = LOWER(?)`, String(v)],
  isNot: (v) => [`LOWER(COALESCE(${column}, '')) <> LOWER(?)`, String(v)],
  contains: (v) => [`COALESCE(${column}, '') ${LIKE}`, `%${like(v)}%`],
})

const numberOps = (column) => ({
  is: (v) => [`COALESCE(${column}, 0) = ?`, number(v)],
  gte: (v) => [`COALESCE(${column}, 0) >= ?`, number(v)],
  // a year of 0 means the file does not say, so it is not "before" anything
  lte: (v) => [`COALESCE(${column}, 0) <= ?${column === "year" ? " AND year > 0" : ""}`, number(v)],
})

// genre holds "Pop; Rock", so one genre is matched between separators
const GENRE = "('; ' || COALESCE(genre, '') || '; ')"

const FIELDS = {
  genre: {
    is: (v) => [`${GENRE} ${LIKE}`, `%; ${like(v)}; %`],
    isNot: (v) => [`${GENRE} NOT ${LIKE}`, `%; ${like(v)}; %`],
    contains: (v) => [`COALESCE(genre, '') ${LIKE}`, `%${like(v)}%`],
  },
  artist: textOps("artist"),
  albumArtist: textOps("album_artist"),
  year: numberOps("year"),
  plays: numberOps("noOfPlays"),
  liked: { is: (v) => ["COALESCE(isLiked, 0) = ?", v === true || v === "true" ? 1 : 0] },
  // in days; a song never played matches neither
  lastPlayed: {
    within: (v) => ["last_played_at >= datetime('now', ?)", `-${number(v)} days`],
    notWithin: (v) => ["last_played_at < datetime('now', ?)", `-${number(v)} days`],
  },
}

const SORTS = {
  title: "LOWER(title)",
  artist: "LOWER(artist), LOWER(album), disc_no, track_no",
  year: "year DESC, LOWER(album), disc_no, track_no",
  plays: "noOfPlays DESC, last_played_at DESC",
  lastPlayed: "last_played_at",
}

const DAY_MS = 86_400_000
// A shuffle that holds for the day: the same list on every reopen until tomorrow.
const shuffled = (now) => {
  const seed = (Math.floor(now / DAY_MS) * 48271) % 2147483647
  return `(id * ${seed}) % 2147483647, id`
}

function condition(rule, params) {
  if (rule?.rules) return group(rule, params)
  const op = Object.hasOwn(FIELDS, rule?.field) && Object.hasOwn(FIELDS[rule.field], rule.op) && FIELDS[rule.field][rule.op]
  if (!op) throw new Error(`unknown rule: ${rule?.field} ${rule?.op}`)
  const [sql, value] = op(rule.value)
  params.push(value)
  return sql
}

const group = ({ match, rules }, params) =>
  rules.length ? `(${rules.map((r) => condition(r, params)).join(match === "any" ? " OR " : " AND ")})` : "1"

/**
 * @param {{ match?: "all" | "any", rules: object[], sort?: string, limit?: number }} spec
 * @returns {{ sql: string, params: (string | number)[] }} throws on a rule it does not know
 */
export function rulesToSql(spec, now = Date.now()) {
  const params = []
  const where = group({ match: spec.match, rules: spec.rules ?? [] }, params)
  const order = spec.sort === "random" ? shuffled(now) : (Object.hasOwn(SORTS, spec.sort) && SORTS[spec.sort]) || SORTS.title
  const limit = Math.max(0, Math.trunc(Number(spec.limit)) || 0)
  return {
    sql: `SELECT * FROM tracks WHERE shadowed_by IS NULL AND ${where} ORDER BY ${order}${limit ? ` LIMIT ${limit}` : ""}`,
    params,
  }
}

const HALF_YEAR = 182
const QUARTER = 91
const GENRE_MIN = 20
const GENRE_MIXES = 8

const BUILT_IN = [
  {
    id: "mix:not-played-6-months",
    rules: [{ field: "lastPlayed", op: "notWithin", value: HALF_YEAR }],
    sort: "lastPlayed",
    limit: 100,
  },
  {
    id: "mix:rediscover",
    rules: [
      { match: "any", rules: [{ field: "liked", op: "is", value: true }, { field: "plays", op: "gte", value: 3 }] },
      { field: "lastPlayed", op: "notWithin", value: QUARTER },
    ],
    sort: "random",
    limit: 50,
  },
  { id: "mix:most-played", rules: [{ field: "plays", op: "gte", value: 1 }], sort: "plays", limit: 50 },
  { id: "mix:never-played", rules: [{ field: "plays", op: "is", value: 0 }], sort: "random", limit: 50 },
]

const genreMix = (genre) => ({
  id: `mix:genre:${genre}`,
  genre,
  rules: [{ field: "genre", op: "is", value: genre }],
  sort: "random",
  limit: 50,
})

function genreTally(db) {
  const tally = new Map()
  for (const { genre } of db.prepare("SELECT genre FROM tracks WHERE shadowed_by IS NULL AND genre <> ''").all()) {
    for (const name of genre.split("; ")) tally.set(name, (tally.get(name) ?? 0) + 1)
  }
  return tally
}

/** Every genre in the library, A to Z. */
export const listGenres = (db) => [...genreTally(db).keys()].sort((a, b) => a.localeCompare(b))

/** The built-in mixes that have songs, each with its `count`. */
export function listMixes(db) {
  const genres = [...genreTally(db)]
    .filter(([, n]) => n >= GENRE_MIN)
    .sort((a, b) => b[1] - a[1])
    .slice(0, GENRE_MIXES)
    .map(([name]) => genreMix(name))
  return [...BUILT_IN, ...genres]
    .map((mix) => ({ id: mix.id, genre: mix.genre ?? null, count: runRules(db, mix).length }))
    .filter((mix) => mix.count)
}

export function runRules(db, spec) {
  const { sql, params } = rulesToSql(spec)
  return db.prepare(sql).all(...params)
}

export function mixTracks(db, id) {
  const mix = id.startsWith("mix:genre:") ? genreMix(id.slice("mix:genre:".length)) : BUILT_IN.find((m) => m.id === id)
  return mix ? runRules(db, mix) : []
}
