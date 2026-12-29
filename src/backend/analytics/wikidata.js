// Asks Wikidata about many artists in one query. It answers faster than
// MusicBrainz and knows more of them, Indian film music especially.
const ENDPOINT = "https://query.wikidata.org/sparql"

// Wikidata matches a label exactly, and writes initials and duos its own way.
const variants = (name) => [...new Set([name, name.replace(/\.(?=\S)/g, ". "), name.replace(/-/g, "\u2013")])]

const genreName = (label) =>
  label.replace(/ music$/i, "").replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())

// An item counts only if it has a MusicBrainz, Spotify or Apple Music id, so a
// namesake from another line of work cannot answer.
const queryFor = (literals) => `SELECT ?name ?item ?born ?citizen ?genre WHERE {
  VALUES ?name { ${literals.map((n) => `${JSON.stringify(n)}@en`).join(" ")} }
  ?item rdfs:label|skos:altLabel ?name .
  FILTER EXISTS { ?item wdt:P434|wdt:P1902|wdt:P2850 [] }
  OPTIONAL { ?item wdt:P19|wdt:P740 ?place . ?place wdt:P17/wdt:P297 ?born }
  OPTIONAL { ?item wdt:P27|wdt:P495 ?state . ?state wdt:P297 ?citizen }
  OPTIONAL { ?item wdt:P136/rdfs:label ?genre . FILTER(LANG(?genre) = "en") }
}`

// The one country every match agrees on, else nothing. Birthplace (or where a
// band formed) says more about "from" than citizenship does.
function agreed(rows) {
  const items = new Map()
  for (const row of rows) {
    const item = items.get(row.item.value) ?? { born: new Set(), citizen: new Set(), genres: new Set() }
    if (row.born) item.born.add(row.born.value)
    if (row.citizen) item.citizen.add(row.citizen.value)
    if (row.genre) item.genres.add(genreName(row.genre.value))
    items.set(row.item.value, item)
  }
  const all = [...items.values()]
  const countries = new Set(all.flatMap((i) => [...(i.born.size ? i.born : i.citizen)]))
  if (countries.size !== 1) return null
  return { country: [...countries][0], genres: [...new Set(all.flatMap((i) => [...i.genres]))].slice(0, 3) }
}

// A Map of name → { country, genres } holding only the artists it could place.
export async function askWikidata(names, { fetch, userAgent }) {
  // "A, B, C" is usually several artists: the first stands in if the whole is unknown
  const first = (name) => (name.includes(",") ? name.split(",")[0].trim() : null)
  const literals = [...new Set(names.flatMap((n) => [n, first(n)].filter(Boolean).flatMap(variants)))]
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "User-Agent": userAgent,
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query: queryFor(literals) }).toString(),
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) throw new Error(`Wikidata ${response.status}`)
  const rows = (await response.json()).results.bindings

  const answerFor = (name) => {
    const wanted = new Set(variants(name))
    return agreed(rows.filter((r) => wanted.has(r.name.value)))
  }
  const found = new Map()
  for (const name of names) {
    const answer = answerFor(name) ?? (first(name) ? answerFor(first(name)) : null)
    if (answer) found.set(name, answer)
  }
  return found
}
