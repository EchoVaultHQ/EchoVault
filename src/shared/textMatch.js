// Search that ignores case and accents, and forgives one typo when nothing matches exactly.

// Only Latin-style accents are stripped: kana voicing marks change the letter.
export const fold = (text) => String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().normalize("NFC")

/** One letter added, dropped, changed or swapped with its neighbour. */
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let x = a.length
  let y = b.length
  while (x > start && y > start && a[x - 1] === b[y - 1]) x--, y--
  const [p, q] = [a.slice(start, x), b.slice(start, y)]
  return (p.length <= 1 && q.length <= 1) || (p.length === 2 && q.length === 2 && p[0] === q[1] && p[1] === q[0])
}

export function search(items, query, textOf) {
  const needle = fold(query).trim()
  if (!needle) return items
  const texts = items.map((item) => fold(textOf(item)))
  const exact = items.filter((_, i) => texts[i].includes(needle))
  const words = needle.split(/\s+/)
  // short words are too easy to hit by accident
  if (exact.length || !words.some((w) => w.length >= 4)) return exact
  return items.filter((_, i) => {
    const parts = texts[i].split(/[^\p{L}\p{N}]+/u)
    return words.every((w) => texts[i].includes(w) || (w.length >= 4 && parts.some((part) => near(w, part))))
  })
}
