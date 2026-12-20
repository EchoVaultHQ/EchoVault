// Pure JS parser for Apple Music TTML lyrics (line + word/syllable timings,
// ttm:agent, and background vocals via ttm:role="x-bg" / itunes:vocal="background").
// Normalized to EchoVault's lyrics shape:
//   { text, timestamps: [{ startTime, endTime, text, words?, agent?, isBackground? }], synchronized, source: "apple" }

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

export function decodeXmlEntities(input) {
  return String(input || "").replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
      ? NAMED_ENTITIES[entity]
      : match
  })
}

function stripComments(xml) {
  return String(xml || "").replace(/<!--[\s\S]*?-->/g, "")
}

function collapseWhitespace(text) {
  return text.replace(/\s+/g, " ").trim()
}

function getAttr(tag, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
  const m = tag.match(re)
  if (!m) return null
  return decodeXmlEntities(m[1] ?? m[2] ?? "")
}

/**
 * Parse Apple TTML timestamps into seconds (float).
 * Supports: "1:02.345", "00:01:02.345", "12.3s", "1.5h", "90m", "100ms", "1h2m3.5s".
 */
export function parseTtmlTimeSec(raw) {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || !/\d/.test(trimmed)) return null

  if (/[hm]/i.test(trimmed)) {
    const unitRe = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi
    let total = 0
    let matchedAny = false
    let consumed = ""
    let m
    while ((m = unitRe.exec(trimmed)) !== null) {
      matchedAny = true
      consumed += m[0]
      const val = Number.parseFloat(m[1])
      if (!Number.isFinite(val)) return null
      const unit = m[2].toLowerCase()
      if (unit === "h") total += val * 3600
      else if (unit === "m") total += val * 60
      else if (unit === "s") total += val
      else if (unit === "ms") total += val / 1000
    }
    if (!matchedAny) return null
    if (trimmed.replace(/\s+/g, "") !== consumed.replace(/\s+/g, "")) return null
    return total
  }

  const clock = trimmed.replace(/s$/i, "").trim()
  const parts = clock.split(":")
  if (parts.length < 1 || parts.length > 3) return null
  let total = 0
  for (const part of parts) {
    if (!/^\d+(?:\.\d+)?$/.test(part.trim())) return null
    total = total * 60 + Number.parseFloat(part)
  }
  return Number.isFinite(total) ? total : null
}

function isBackgroundSpan(openTag) {
  const role = getAttr(openTag, "ttm:role") || ""
  const vocal = getAttr(openTag, "itunes:vocal") || ""
  return role.toLowerCase() === "x-bg" || vocal.toLowerCase() === "background"
}

/**
 * Parse inline <span> elements inside a <p> body into flat word/syllable leaves.
 * Preserves whitespace between spans so concatenating word.text rebuilds the line.
 */
function parseLineBody(inner, preserveSpace) {
  const words = []
  let plain = ""
  let pos = 0
  const stack = [] // { start, end, background, hasTimedChild }
  let timedFound = false

  const emitText = (rawText) => {
    const text = decodeXmlEntities(rawText)
    if (!text) return
    plain += text
    const top = stack[stack.length - 1]
    if (top && top.start !== null) {
      words.push({
        text,
        startTime: top.start,
        endTime: top.end,
        background: top.background,
      })
    } else if (words.length > 0) {
      words.push({
        text,
        startTime: null,
        endTime: null,
        background: top ? top.background : false,
      })
    }
  }

  while (pos < inner.length) {
    const lt = inner.indexOf("<", pos)
    if (lt === -1) {
      emitText(inner.slice(pos))
      break
    }
    if (lt > pos) emitText(inner.slice(pos, lt))
    const gt = inner.indexOf(">", lt)
    if (gt === -1) {
      emitText(inner.slice(lt))
      break
    }
    const tag = inner.slice(lt, gt + 1)
    pos = gt + 1

    if (/^<\/\s*span\s*>/i.test(tag)) {
      stack.pop()
      continue
    }
    if (/^<\s*br\b/i.test(tag)) {
      emitText(" ")
      continue
    }
    if (/^<\s*span\b/i.test(tag)) {
      const selfClosing = /\/>\s*$/.test(tag)
      const start = parseTtmlTimeSec(getAttr(tag, "begin"))
      const end = parseTtmlTimeSec(getAttr(tag, "end"))
      if (start !== null) timedFound = true
      const parentBg = stack.length > 0 ? stack[stack.length - 1].background : false
      const background = parentBg || isBackgroundSpan(tag)
      if (!selfClosing) {
        stack.push({ start, end, background })
      }
      continue
    }
    // Ignore other inline tags
  }

  const lineText = preserveSpace ? plain.replace(/\r?\n/g, " ").trim() : collapseWhitespace(plain)
  if (!timedFound) {
    return { text: lineText, words: null }
  }

  // Filter out leading/trailing untimed whitespace tokens
  const cleanWords = words.filter((w) => w.text.length > 0)
  return {
    text: lineText,
    words: cleanWords.length > 0 ? cleanWords : null,
  }
}

/**
 * Parse Apple Music TTML XML string into EchoVault's normalized lyrics object.
 * Returns null if the document contains no usable lyric lines.
 */
export function parseTtml(ttml) {
  if (typeof ttml !== "string" || !ttml.trim()) return null
  const cleaned = stripComments(ttml)
  const docPreserve = /^preserve$/i.test(getAttr((cleaned.match(/<tt\b[^>]*>/i) || [""])[0], "xml:space") || "")

  const lines = []
  let synchronized = false
  let pos = 0
  const divAgents = []

  const scanDivAgents = (chunk) => {
    const tagRe = /<(\/?)div\b([^>]*)>/gi
    let m
    while ((m = tagRe.exec(chunk)) !== null) {
      if (m[1] === "/") {
        divAgents.pop()
      } else if (!/\/\s*$/.test(m[2])) {
        divAgents.push(getAttr(`<div ${m[2]}>`, "ttm:agent") || null)
      }
    }
  }

  while (pos < cleaned.length) {
    const match = /<p\b[^>]*>/i.exec(cleaned.slice(pos))
    if (!match) break
    const openAt = pos + match.index
    const open = match[0]
    scanDivAgents(cleaned.slice(pos, openAt))

    const tagEnd = openAt + open.length
    let inner = ""
    let next = tagEnd

    if (/\/>\s*$/.test(open)) {
      inner = ""
      next = tagEnd
    } else {
      const closeMatch = /<\/p\s*>/i.exec(cleaned.slice(tagEnd))
      if (closeMatch) {
        inner = cleaned.slice(tagEnd, tagEnd + closeMatch.index)
        next = tagEnd + closeMatch.index + closeMatch[0].length
      } else {
        inner = cleaned.slice(tagEnd)
        next = cleaned.length
      }
    }

    const startTime = parseTtmlTimeSec(getAttr(open, "begin"))
    const endTime = parseTtmlTimeSec(getAttr(open, "end"))
    const xmlSpace = getAttr(open, "xml:space")
    const preserveSpace = xmlSpace ? xmlSpace.toLowerCase() === "preserve" : docPreserve
    const agentAttr = getAttr(open, "ttm:agent")
    const agent = (agentAttr && agentAttr.trim()) || [...divAgents].reverse().find(Boolean) || null

    const { text, words } = parseLineBody(inner, preserveSpace)
    if (text) {
      if (startTime !== null) synchronized = true
      lines.push({
        startTime: startTime ?? 0,
        endTime,
        text,
        ...(words ? { words } : {}),
        ...(agent ? { agent } : {}),
      })
    }

    pos = next
  }

  if (lines.length === 0) return null

  // Fill missing endTime from next timed line's startTime
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].endTime !== null) continue
    const start = lines[i].startTime
    const nextLine = lines.slice(i + 1).find((l) => l.startTime > start)
    lines[i].endTime = nextLine ? nextLine.startTime : start + 5
  }

  return {
    text: lines.map((l) => l.text).join("\n"),
    timestamps: synchronized ? lines : null,
    synchronized,
    source: "apple",
  }
}
