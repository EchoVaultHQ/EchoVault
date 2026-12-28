import { describe, expect, it, vi } from "vitest"
import { DatabaseSync } from "node:sqlite"
import { createLookup, matchCountry } from "./lookup.js"
import { createStore, SCHEMA } from "./store.js"

const found = (over) => ({ id: "m1", name: "Ado", score: 100, country: "JP", ...over })

describe("matchCountry", () => {
  it("accepts an exact name or alias, ignoring case", () => {
    expect(matchCountry("ado", [found()])).toEqual({ status: "found", country: "JP", mbid: "m1", genres: [] })
    expect(matchCountry("アド", [found({ aliases: [{ name: "アド" }] })]).country).toBe("JP")
  })

  it("keeps Kosovo, and drops only the codes that are not countries", () => {
    expect(matchCountry("Ado", [found({ country: "XK" })]).country).toBe("XK")
    for (const country of ["XW", "XE", "XU", "XC", "XG"]) {
      expect(matchCountry("Ado", [found({ country })]).country).toBe(null)
    }
  })

  it("finds a romanised name among the aliases, ignoring accents", () => {
    const sakamoto = found({ name: "坂本龍一", score: 80, aliases: [{ name: "Ryūichi Sakamoto" }] })
    const duo = found({ id: "m2", name: "Alva Noto + Ryuichi Sakamoto", country: undefined })
    expect(matchCountry("Ryuichi Sakamoto", [duo, sakamoto]).country).toBe("JP")
  })

  it("rejects weak, different, ambiguous and non-country matches", () => {
    const unknown = { status: "unknown", country: null, mbid: null, genres: [] }
    expect(matchCountry("Ado", [found({ score: 70 })])).toEqual(unknown)
    expect(matchCountry("Ado", [found({ name: "Adon" })])).toEqual(unknown)
    expect(matchCountry("Ado", [found(), found({ id: "m2", country: "US" })])).toEqual(unknown)
    expect(matchCountry("Ado", [found({ country: "XW" })]).country).toBe(null)
    expect(matchCountry("Ado", [])).toEqual(unknown)
  })
})

function fakeStore(names, enabled = true) {
  const saved = []
  return {
    saved,
    lookupEnabled: () => enabled,
    unaskedArtists: () => [],
    markAsked: () => {},
    pendingArtists: () => names.filter((n) => !saved.some((s) => s.name === n)),
    saveArtist: (row) => saved.push(row),
  }
}
const reply = (artists) => ({ ok: true, json: async () => ({ artists }) })

describe("genres from artist tags", () => {
  it("keeps the three most voted styles and drops other tags", () => {
    const tags = [
      { name: "uk", count: 9 },
      { name: "folk pop", count: 6 },
      { name: "pop", count: 16 },
      { name: "guitarist", count: 2 },
      { name: "singer-songwriter", count: 5 },
      { name: "soul", count: 1 },
      { name: "rock", count: 0 },
    ]
    expect(matchCountry("Ado", [found({ tags })]).genres).toEqual(["Pop", "Folk Pop", "Singer-Songwriter"])
  })
})

describe("createLookup", () => {
  it("places a comma-separated credit by its first artist", async () => {
    const store = fakeStore(["Ado, Someone Else"])
    const fetch = vi.fn(async (url) => reply(String(url).includes("Else") ? [] : [found()]))
    await createLookup({ store, fetch, sleep: async () => {} }).run()
    expect(store.saved[0]).toMatchObject({ name: "Ado, Someone Else", country: "JP" })
  })

  it("looks each artist up once, at most one request a second", async () => {
    const store = fakeStore(["Ado", "B"])
    const fetch = vi.fn(async () => reply([found()]))
    const sleep = vi.fn(async () => {})
    const onChange = vi.fn()
    await createLookup({ store, fetch, sleep, userAgent: "EchoVault/1", onChange }).run()

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sleep.mock.calls.every(([ms]) => ms >= 1000)).toBe(true)
    expect(fetch.mock.calls[0][1].headers["User-Agent"]).toBe("EchoVault/1")
    expect(store.saved.map((s) => s.status)).toEqual(["found", "unknown"])
    expect(onChange).toHaveBeenCalled()
  })

  it("sends nothing while switched off", async () => {
    const fetch = vi.fn()
    await createLookup({ store: fakeStore(["Ado"], false), fetch }).run()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("stops as soon as it is switched off", async () => {
    let enabled = true
    const store = { ...fakeStore(["A", "B"]), lookupEnabled: () => enabled }
    const fetch = vi.fn(async () => { enabled = false; return reply([]) })
    await createLookup({ store, fetch, sleep: async () => {} }).run()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("backs off while busy, records nothing, and gives up after ten in a row", async () => {
    const store = fakeStore(["A", "B"])
    const fetch = vi.fn(async () => ({ ok: false, status: 503 }))
    const sleep = vi.fn(async () => {})
    await createLookup({ store, fetch, sleep }).run()
    expect(fetch).toHaveBeenCalledTimes(10)
    expect(Math.min(...sleep.mock.calls.map(([ms]) => ms))).toBeGreaterThanOrEqual(1100)
    expect(store.saved).toEqual([])
  })

  it("lets other artists go while one is refused", async () => {
    const store = fakeStore(["A", "B"])
    const fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValue(reply([]))
    await createLookup({ store, fetch, sleep: async () => {} }).run()
    expect(store.saved.map((s) => s.name)).toEqual(["B", "A"])
  })

  it("carries on once the service answers again", async () => {
    const store = fakeStore(["Ado"])
    const fetch = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(reply([found()]))
    await createLookup({ store, fetch, sleep: async () => {} }).run()
    expect(store.saved).toEqual([expect.objectContaining({ name: "Ado", country: "JP" })])
  })

  it("does not repeat a query the service rejects", async () => {
    const store = fakeStore(["A"])
    const fetch = vi.fn(async () => ({ ok: false, status: 400 }))
    await createLookup({ store, fetch, sleep: async () => {} }).run()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(store.saved).toEqual([{ name: "A", status: "error" }])
  })
})

describe("Wikidata first", () => {
  const row = (name, item, over) => ({
    name: { value: name },
    item: { value: item },
    ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, { value: v }])),
  })
  const sparql = (bindings) => ({ ok: true, json: async () => ({ results: { bindings } }) })
  const setup = (names) => {
    const db = new DatabaseSync(":memory:")
    db.exec(SCHEMA)
    const store = createStore(db)
    store.setLookupEnabled(true)
    for (const name of names) db.prepare("INSERT INTO library_artists (name) VALUES (?)").run(name)
    return { db, store }
  }
  const run = (store, fetch) => createLookup({ store, fetch, sleep: async () => {} }).run()

  it("places artists in one query and leaves only the rest to MusicBrainz", async () => {
    const { store } = setup(["A.R. Rahman", "Diljit Dosanjh", "Arijit Singh, Guest", "Nobody"])
    const fetch = vi.fn(async (url) =>
      String(url).includes("wikidata")
        ? sparql([
            row("A. R. Rahman", "Q1", { citizen: "IN", genre: "filmi music" }),
            row("Diljit Dosanjh", "Q2", { born: "IN", citizen: "US" }),
            row("Arijit Singh", "Q3", { born: "IN" }),
          ])
        : reply([])
    )
    await run(store, fetch)

    expect(store.artist("A.R. Rahman")).toEqual({ country: "IN", status: "found" })
    expect(store.artist("Diljit Dosanjh").country).toBe("IN")
    expect(store.artist("Arijit Singh, Guest").country).toBe("IN")
    expect(store.artistGenres().get("a.r. rahman")).toEqual(["Filmi"])
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("wikidata"))).toHaveLength(1)
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("Nobody"))).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("leaves namesakes from different countries to MusicBrainz", async () => {
    const { store } = setup(["Queen"])
    const fetch = vi.fn(async (url) =>
      String(url).includes("wikidata")
        ? sparql([row("Queen", "Q1", { born: "GB" }), row("Queen", "Q2", { born: "US" })])
        : reply([found({ name: "Queen", country: "GB" })])
    )
    await run(store, fetch)
    expect(store.artist("Queen").country).toBe("GB")
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("asks again about artists MusicBrainz could not place earlier, once", async () => {
    const { store } = setup(["Pritam"])
    store.saveArtist({ name: "Pritam", status: "unknown" })
    const fetch = vi.fn(async () => sparql([]))
    await run(store, fetch)
    await run(store, fetch)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("keeps the genres already known when Wikidata has none", async () => {
    const { store } = setup(["Pritam"])
    store.saveArtist({ name: "Pritam", status: "found", genres: ["Pop"] })
    await run(store, vi.fn(async () => sparql([row("Pritam", "Q1", { born: "IN" })])))
    expect(store.artist("Pritam").country).toBe("IN")
    expect(store.artistGenres().get("pritam")).toEqual(["Pop"])
  })

  it("falls back to MusicBrainz when Wikidata refuses", async () => {
    const { store } = setup(["Ado"])
    const fetch = vi.fn(async (url) => (String(url).includes("wikidata") ? { ok: false, status: 429 } : reply([found()])))
    await run(store, fetch)
    expect(store.artist("Ado").country).toBe("JP")
  })
})
