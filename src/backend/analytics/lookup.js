// Finds each artist's country: Wikidata first, in batches, then MusicBrainz for
// the rest. Artist names only and no key; MusicBrainz gets no more than one
// request a second, as their terms ask.
import { askWikidata } from "./wikidata.js"

const ENDPOINT = "https://musicbrainz.org/ws/2/artist"
const GAP_MS = 1100
const BATCH = 50
// MusicBrainz codes that are not current countries: Europe, Worldwide, Unknown,
// Czechoslovakia, East Germany. Other X codes are real: XK is Kosovo.
const NOT_COUNTRIES = new Set(["XE", "XW", "XU", "XC", "XG"])
const GIVE_UP_AFTER = 10 // failures in a row
// An alias (often the romanised form of the name) scores lower than the name.
const MIN_SCORE = 90
const MIN_ALIAS_SCORE = 75
// Waits before asking again when MusicBrainz is busy or unreachable.
const BACKOFF_MS = [1500, 2000, 3000, 5000, 10000, 30000]

const same = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: "base" }) === 0
const unknown = { status: "unknown", country: null, mbid: null, genres: [] }
// Artist tags are free text ("uk", "guitarist", "seen live"): keep those naming a style.
const STYLE =
  /pop|rock|hip.?hop|\brap\b|jazz|classical|soundtrack|score|electro|dance|house|techno|trance|\bedm\b|folk|country|blues|soul|r&b|rnb|funk|disco|metal|punk|reggae|latin|ambient|indie|alternative|singer-songwriter|world|filmi|bollywood|gospel|opera|trap|lo-?fi|bhangra|carnatic|hindustani/

function genresOf(tags = []) {
  return tags
    .filter((t) => t.count > 0 && STYLE.test(t.name))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    // written as file tags usually are, so "pop" and "Pop" are one genre
    .map((t) => t.name.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()))
}

export function matchCountry(name, results = []) {
  const byName = results.filter((r) => r.score >= MIN_SCORE && same(r.name, name))
  const exact = byName.length
    ? byName
    : results.filter((r) => r.score >= MIN_ALIAS_SCORE && r.aliases?.some((a) => same(a.name, name)))
  const best = exact[0]
  if (!best) return unknown
  // two artists of this name, equally likely, from different places
  if (exact.some((r) => r.score === best.score && r.country && r.country !== best.country)) return unknown
  const country = best.country && !NOT_COUNTRIES.has(best.country) ? best.country : null
  return { status: "found", country, mbid: best.id, genres: genresOf(best.tags) }
}

export function createLookup({
  store,
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  userAgent,
  onChange = () => {},
  log,
}) {
  let running = null

  async function search(name) {
    const quoted = name.replace(/[\\"]/g, "\\$&")
    const url = `${ENDPOINT}?${new URLSearchParams({ query: `artist:"${quoted}" OR alias:"${quoted}"`, fmt: "json", limit: "5" })}`
    const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(10000) })
    if (!response.ok) {
      const error = new Error(`MusicBrainz ${response.status}`)
      // any other 4xx is about this query, and asking again will not change it
      error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429
      throw error
    }
    return (await response.json()).artists
  }

  async function drain() {
    let failures = 0
    // MusicBrainz sheds load with 503s: a refused artist waits while others go.
    const refused = new Set()
    // one refusal and MusicBrainz takes over until the next run
    let wikidata = true
    while (store.lookupEnabled()) {
      const unasked = wikidata ? store.unaskedArtists(BATCH) : []
      if (unasked.length) {
        try {
          const found = await askWikidata(unasked, { fetch, userAgent })
          if (!store.lookupEnabled()) return
          for (const [name, answer] of found) store.saveArtist({ name, status: "found", ...answer })
          store.markAsked(unasked)
          if (found.size) onChange()
        } catch (err) {
          log?.info(`analytics :: Wikidata unavailable: ${err.message}`)
          wikidata = false
        }
        await sleep(GAP_MS)
        continue
      }
      const pending = store.pendingArtists(50)
      if (!pending.length) return
      let name = pending.find((n) => !refused.has(n))
      if (name === undefined) {
        refused.clear()
        name = pending[0]
      }
      try {
        let match = matchCountry(name, await search(name))
        // "A, B, C" is usually several artists. Only split once the whole name
        // is not found, so that "Earth, Wind & Fire" stays one.
        if (match.status === "unknown" && name.includes(",")) {
          await sleep(GAP_MS)
          const first = name.split(",")[0].trim()
          match = matchCountry(first, await search(first))
        }
        failures = 0
        if (!store.lookupEnabled()) return
        store.saveArtist({ name, ...match })
        onChange()
      } catch (err) {
        if (err.permanent) {
          log?.warn(`analytics :: lookup rejected: ${err.message}`)
          store.saveArtist({ name, status: "error" })
        } else {
          // normal when MusicBrainz is busy
          log?.info(`analytics :: lookup will retry: ${err.message}`)
          // Temporary: record nothing, so the artist is asked again. Opening
          // the view or the next play restarts a queue that gave up.
          refused.add(name)
          if (++failures === GIVE_UP_AFTER) return
          await sleep(BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1])
        }
      }
      await sleep(GAP_MS)
    }
  }

  return {
    // Safe to call often: one queue runs at a time.
    run() {
      running ??= drain().finally(() => {
        running = null
      })
      return running
    },
  }
}
