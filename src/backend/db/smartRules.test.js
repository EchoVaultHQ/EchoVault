import { beforeEach, describe, expect, it, vi } from "vitest"
import { createTestDb } from "./testDb.js"
import { listGenres, listMixes, mixTracks, rulesToSql, runRules } from "./smartRules.js"

vi.mock("../../logger.js", () => ({ default: { info: vi.fn(), debug: vi.fn() } }))

let db
const add = (title, { genre = "", year = 0, artist = "A", liked = 0, plays = 0, daysAgo = null } = {}) =>
  db
    .prepare(
      `INSERT INTO tracks (file_path, title, genre, year, artist, isLiked, noOfPlays, last_played_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN NULL ELSE datetime('now', ?) END)`
    )
    .run(`/${title}`, title, genre, year, artist, liked, plays, daysAgo, `-${daysAgo} days`)

const titles = (rows) => rows.map((r) => r.title)
const find = (rules, extra) => titles(runRules(db, { rules, ...extra }))

beforeEach(() => {
  db = createTestDb()
  add("old", { genre: "Pop; Art Pop", year: 1997, liked: 1, plays: 1, daysAgo: 400 })
  add("fresh", { genre: "Rock", year: 2024, plays: 9, daysAgo: 1 })
  add("unheard", { genre: "Art Pop", artist: "100% B" })
})

describe("rulesToSql", () => {
  it("matches a whole genre out of several", () => {
    expect(find([{ field: "genre", op: "is", value: "pop" }])).toEqual(["old"])
    expect(find([{ field: "genre", op: "isNot", value: "art pop" }])).toEqual(["fresh"])
  })

  it("combines rules by all or any", () => {
    const rules = [{ field: "year", op: "lte", value: "2000" }, { field: "plays", op: "gte", value: 5 }]
    expect(find(rules)).toEqual([])
    expect(find(rules, { match: "any" })).toEqual(["fresh", "old"])
  })

  it("treats LIKE wildcards in a value as text", () => {
    expect(find([{ field: "artist", op: "contains", value: "0%" }])).toEqual(["unheard"])
    expect(find([{ field: "artist", op: "contains", value: "_" }])).toEqual([])
  })

  it("sorts and limits", () => {
    expect(find([], { sort: "plays", limit: 2 })).toEqual(["fresh", "old"])
    expect(find([], { sort: "random" })).toEqual(find([], { sort: "random" }))
  })

  it("refuses unknown fields, operators and non-numbers", () => {
    for (const rule of [
      { field: "id; DROP TABLE tracks", op: "is", value: 1 },
      { field: "genre", op: "constructor", value: 1 },
      { field: "year", op: "gte", value: "x" },
    ]) {
      expect(() => rulesToSql({ rules: [rule] })).toThrow()
    }
    expect(rulesToSql({ rules: [], sort: "__proto__", limit: "1; DROP" }).sql).toMatch(/ORDER BY LOWER\(title\)$/)
  })
})

describe("mixes", () => {
  it("lists only mixes that have songs", () => {
    expect(listMixes(db).map((m) => [m.id, m.count])).toEqual([
      ["mix:not-played-6-months", 1],
      ["mix:rediscover", 1],
      ["mix:most-played", 2],
      ["mix:never-played", 1],
    ])
    expect(titles(mixTracks(db, "mix:rediscover"))).toEqual(["old"])
    expect(mixTracks(db, "mix:nope")).toEqual([])
  })

  it("lists every genre once", () => {
    expect(listGenres(db)).toEqual(["Art Pop", "Pop", "Rock"])
  })

  it("adds a genre mix from twenty songs up", () => {
    for (let i = 0; i < 20; i++) add(`j${i}`, { genre: "Jazz" })
    expect(listMixes(db).at(-1)).toEqual({ id: "mix:genre:Jazz", genre: "Jazz", count: 20 })
    expect(mixTracks(db, "mix:genre:Jazz")).toHaveLength(20)
  })
})
