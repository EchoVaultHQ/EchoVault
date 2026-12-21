// Builds docs/changelog/index.html, docs/changelog/feed.xml and docs/release.json from the GitHub releases of EchoVault.
// release.json is what the download buttons on the home page read, so visitors never call the GitHub API themselves.
//
//   node scripts/build-changelog.mjs                 # fetch from the GitHub API (GITHUB_TOKEN is used if set)
//   node scripts/build-changelog.mjs --from file.json  # read a saved API response instead (offline / tests)
//
// The page is static on purpose: the product site makes no third-party requests, so nothing is fetched
// in the visitor's browser. Re-run this after publishing a release and commit the output.
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const REPO = "EchoVaultHQ/EchoVault"
const SITE = "https://echovaulthq.github.io/EchoVault"
const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const outDir = join(root, "docs", "changelog")

// ---------- Source ----------

async function loadReleases() {
  const i = process.argv.indexOf("--from")
  if (i > -1) return JSON.parse(await readFile(process.argv[i + 1], "utf8"))
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "echovault-site-build" }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers })
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`)
  return res.json()
}

// ---------- Release notes -> structure ----------
// Notes were written by hand over many releases, so the parser is forgiving: markdown headings, a bold line,
// or a short plain line all open a section; "-" bullets (one nesting level) are items.

const SECTION_ALIASES = [
  [/^(what'?s new|new( features?)?|added)$/i, "New"],
  [/^(bug ?fix(es)?|fix(es|ed)?( (&|and) improvements)?|hot ?fix)$/i, "Fixes"],
  [/^(enhancements?|improvements?|changed|changes)$/i, "Improved"],
]

const HIDDEN_SECTIONS = /^(two things for you|what's left)$/i

function sectionName(raw) {
  const t = raw.replace(/\*\*/g, "").replace(/[:：]\s*$/, "").trim()
  for (const [re, name] of SECTION_ALIASES) if (re.test(t)) return name
  return t
}

function releaseTitle(line) {
  // "EchoVault 2.7.0 Beta: Enhance Studio" / "EchoVault 2.6.0-beta — the UI overhaul" -> subtitle only
  const m = line.replace(/^#+\s*/, "").match(/^EchoVault.*?(?:\s[—–-]\s|:\s)(.+)$/i)
  if (!m) return ""
  const t = m[1].trim()
  if (/beta|alpha|release notes|^v?\d/i.test(t)) return ""
  return t[0].toUpperCase() + t.slice(1)
}

function parseNotes(body) {
  const lines = (body || "").replace(/\r/g, "").split("\n")
  const out = { title: "", summary: [], sections: [] }
  let section = null
  let last = null // last item, so continuation lines and nested bullets attach to it
  const open = (name) => {
    section = { name, items: [] }
    out.sections.push(section)
    last = null
    return section
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = raw.trim()
    if (!line) continue

    if (/^#*\s*EchoVault\b.*(beta|alpha|release notes|\d+\.\d+)/i.test(line) && !section && !out.summary.length) {
      out.title = out.title || releaseTitle(line)
      continue
    }
    if (/^#{1,4}\s+/.test(line)) {
      const name = sectionName(line.replace(/^#+\s+/, "").replace(/\s#+$/, ""))
      if (name) open(name)
      continue
    }
    if (/^\*\*[^*]+\*\*$/.test(line)) {
      open(sectionName(line))
      continue
    }
    const bullet = raw.match(/^(\s*)[-*]\s+(.*)$/)
    if (bullet) {
      const nested = bullet[1].length >= 2 && last
      if (nested) last.children.push(bullet[2].trim())
      else {
        const target = section || open("Changes")
        last = { text: bullet[2].trim(), children: [] }
        target.items.push(last)
      }
      continue
    }
    // short plain line with no sentence punctuation: a section heading
    if (line.length <= 48 && !/[.!?,;]$/.test(line)) {
      open(sectionName(line))
      continue
    }
    if (last && /^\s{2,}\S/.test(raw)) {
      // wrapped continuation of the previous bullet
      const tgt = last.children.length ? last.children : null
      if (tgt) tgt[tgt.length - 1] += " " + line
      else last.text += " " + line
      continue
    }
    if (!section) out.summary.push(line)
    else {
      section.items.push({ text: line, children: [], para: true })
      last = null
    }
  }
  // "Two things for you" (v2.7.0) and "What's left" (v2.8.0) are notes to the maintainer that leaked into the published notes
  out.sections = out.sections.filter((s) => s.items.length && !HIDDEN_SECTIONS.test(s.name))
  return out
}

// ---------- Rendering ----------

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
}

const slug = (v) => "v" + v.replace(/\./g, "-")
const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
const fmtShort = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })

function renderItems(items) {
  // consecutive paragraphs render as <p>, bullets as one <ul>
  let html = ""
  let list = ""
  const flush = () => {
    if (list) html += `<ul>${list}</ul>`
    list = ""
  }
  for (const it of items) {
    if (it.para) {
      flush()
      html += `<p class="rel-p">${inline(it.text)}</p>`
      continue
    }
    const kids = it.children.length ? `<ul>${it.children.map((c) => `<li>${inline(c)}</li>`).join("")}</ul>` : ""
    list += `<li>${inline(it.text)}${kids}</li>`
  }
  flush()
  return html
}

function renderSection(s) {
  const body = renderItems(s.items)
  if (/^under the hood$/i.test(s.name)) {
    return `<details class="rel-sec rel-hood"><summary><h3>${esc(s.name)}</h3></summary>${body}</details>`
  }
  return `<section class="rel-sec"><h3>${esc(s.name)}</h3>${body}</section>`
}

function renderRelease(r, i) {
  const n = r.notes
  const id = slug(r.version)
  const summary = n.summary.map((p) => `<p class="rel-sum">${inline(p)}</p>`).join("")
  return `
        <article class="rel${i === 0 ? " is-latest" : ""}" id="${id}" data-version="${id}">
          <header class="rel-head">
            <h2 class="display"><a href="#${id}">${r.version}</a><span class="chan">${esc(r.channel)}</span></h2>
            <p class="rel-meta"><time datetime="${r.date.slice(0, 10)}">${fmtDate(r.date)}</time>${i === 0 ? '<span class="pill">Latest</span>' : ""}</p>
            ${n.title ? `<p class="rel-title">${esc(n.title)}</p>` : ""}
            ${summary}
          </header>
          ${n.sections.map(renderSection).join("\n          ")}
          <p class="rel-foot"><a href="${r.url}" target="_blank" rel="noopener">Notes and installers on GitHub<svg class="lucide ext" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10" /><path d="M7 17 17 7" /></svg><span class="sr-only">(opens in a new tab)</span></a></p>
        </article>`
}

function renderRail(releases) {
  // group by major.minor series so a long history stays scannable
  const groups = new Map()
  for (const r of releases) {
    const key = r.version.split(".").slice(0, 2).join(".")
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }
  return [...groups]
    .map(
      ([key, list], gi) => `
          <details class="rail-group"${gi === 0 ? " open" : ""} data-series>
            <summary><span class="rail-series">${key}</span><span class="rail-count">${list.length}</span></summary>
            <ol>${list
              .map(
                (r) =>
                  `<li><a href="#${slug(r.version)}" data-rail="${slug(r.version)}"><span class="rv">${r.version}</span><span class="rd">${fmtShort(r.date)}</span></a></li>`,
              )
              .join("")}</ol>
          </details>`,
    )
    .join("")
}

const ICON_EXT =
  '<svg class="lucide ext" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10" /> <path d="M7 17 17 7" /></svg>'
const ICON_GH =
  '<svg class="gh" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12.297c0-6.627-5.373-12-12-12"/></svg>'

function renderPage(releases) {
  const latest = releases[0]
  const desc = `Every EchoVault release in plain words: what's new, what's fixed and what changed under the hood. Latest: ${latest.version} (${fmtShort(latest.date)}).`
  return `<!doctype html>
<html lang="en" data-theme="obsidian">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Changelog: what's new in EchoVault</title>
    <meta name="description" content="${esc(desc)}" />
    <script>document.documentElement.classList.add("js")</script>
    <meta name="theme-color" content="#000000" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="Changelog: what's new in EchoVault" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:image" content="https://raw.githubusercontent.com/EchoVaultHQ/EchoVault/main/docs/assets/og.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="alternate" type="application/atom+xml" title="EchoVault releases" href="./feed.xml" />
    <link rel="stylesheet" href="../index.css" />
    <link rel="stylesheet" href="../site.css" />
    <link rel="stylesheet" href="./changelog.css" />
    <link rel="icon" type="image/png" href="../assets/app-icon.png" />
    <link rel="preload" href="../assets/fonts/geist-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="../assets/fonts/geist-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />
  </head>
  <body class="changelog">
    <a class="skip-link" href="#main">Skip to content</a>

    <header class="site-nav">
      <a class="nav-brand" href="../" aria-label="EchoVault home">
        <img src="../assets/app-icon.png" alt="" width="28" height="28" />
        <span>EchoVault</span>
      </a>
      <nav class="nav-links" id="nav-links" aria-label="Primary">
        <a href="../#control">Features</a>
        <a href="../apple-music/">Apple Music</a>
        <a href="../#themes">Themes</a>
        <a href="../#about">About</a>
        <a href="../roadmap/">Roadmap</a>
        <a href="./" aria-current="page">Changelog</a>
      </nav>
      <div class="nav-actions">
        <a class="star-link" href="https://github.com/${REPO}" target="_blank" rel="noopener" aria-label="Star EchoVault on GitHub">
          ${ICON_GH}
          <span class="star-tip" aria-hidden="true">Star on GitHub</span>
        </a>
        <a class="nav-cta" href="../#install">Download</a>
        <button class="nav-toggle" aria-label="Toggle navigation" aria-expanded="false" aria-controls="nav-links">
          <svg class="lucide" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="12" y2="12" /> <line x1="4" x2="20" y1="6" y2="6" /> <line x1="4" x2="20" y1="18" y2="18" /></svg>
        </button>
      </div>
    </header>

    <main id="main">
      <section class="cl-hero">
        <div class="cl-hero-inner">
          <h1 class="display">What&rsquo;s new in EchoVault</h1>
          <p class="lead">Every release in plain words: what you can do now, what was fixed, and what changed under the hood. EchoVault is in beta and ships often.</p>
          <div class="cta-row">
            <a class="btn btn-solid" href="../#install">Download ${latest.version}</a>
          </div>
        </div>
      </section>

      <div class="cl-wrap">
        <nav class="cl-rail" aria-label="Releases">${renderRail(releases)}
        </nav>
        <div class="cl-col">${releases.map(renderRelease).join("\n")}
          <p class="cl-end">That&rsquo;s the whole history. Older notes, source and issues live on <a href="https://github.com/${REPO}/releases" target="_blank" rel="noopener">GitHub${ICON_EXT}<span class="sr-only">(opens in a new tab)</span></a>.</p>
        </div>
      </div>
    </main>

    <footer class="cl-footer">
      <div class="cl-footer-bar">
        <div class="footer-brand">
          <a href="../" class="footer-name">EchoVault</a>
          <span class="footer-tag">Free, open source and local-first.</span>
        </div>
        <nav class="footer-links" aria-label="Footer">
          <a class="foot-btn" href="https://github.com/${REPO}" target="_blank" rel="noopener"><span>GitHub</span></a>
          <a class="foot-btn" href="./feed.xml"><span>Feed</span></a>
          <a class="foot-btn foot-btn-solid" href="../#install"><span>Download</span></a>
        </nav>
      </div>
    </footer>

    <script src="./changelog.js"></script>
  </body>
</html>
`
}

function renderFeed(releases) {
  const updated = releases[0].date
  const entries = releases
    .slice(0, 20)
    .map((r) => {
      const body = r.notes.sections
        .map((s) => `<h3>${esc(s.name)}</h3><ul>${s.items.map((it) => `<li>${inline(it.text)}</li>`).join("")}</ul>`)
        .join("")
      const summary = r.notes.summary.map((p) => `<p>${inline(p)}</p>`).join("")
      return `  <entry>
    <id>tag:github.com,2025:${REPO}/${r.tag}</id>
    <title>EchoVault ${r.version} ${esc(r.channel)}</title>
    <updated>${r.date}</updated>
    <link rel="alternate" href="${SITE}/changelog/#${slug(r.version)}" />
    <content type="html">${esc(summary + body)}</content>
  </entry>`
    })
    .join("\n")
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${SITE}/changelog/</id>
  <title>EchoVault releases</title>
  <updated>${updated}</updated>
  <link rel="self" href="${SITE}/changelog/feed.xml" />
  <link rel="alternate" href="${SITE}/changelog/" />
${entries}
</feed>
`
}

// ---------- Main ----------

const raw = await loadReleases()
const releases = raw
  // GitHub API uses tag_name/published_at/html_url; `gh --json` uses tagName/publishedAt/url
  .map((r) => ({
    tag: r.tag_name ?? r.tagName,
    date: r.published_at ?? r.publishedAt,
    url: r.html_url ?? r.url ?? `https://github.com/${REPO}/releases/tag/${r.tag_name ?? r.tagName}`,
    draft: r.draft ?? r.isDraft,
    body: r.body ?? "",
  }))
  .filter((r) => !r.draft && /^v\d+\.\d+\.\d+(-(beta|rc\.?\d*))?$/.test(r.tag) && r.body.trim().length > 30)
  .map((r) => {
    const version = r.tag.slice(1).replace(/-(beta|rc.*)$/, "")
    return { ...r, version, channel: /beta/.test(r.tag) ? "Beta" : /rc/.test(r.tag) ? "RC" : "", notes: parseNotes(r.body) }
  })
  .filter((r) => r.notes.sections.length || r.notes.summary.length)
  .sort((a, b) => new Date(b.date) - new Date(a.date))

// The newest published release that actually ships installers ("latest" can be a model-assets release without any).
// The home page's download buttons read this file instead of asking GitHub.
const isApp = (a) => /\.(Setup\.exe|dmg|AppImage)$/i.test(a.name)
const appRelease = raw
  .filter((r) => !(r.draft ?? r.isDraft) && (r.assets ?? []).some(isApp))
  .sort((a, b) => new Date(b.published_at ?? b.publishedAt) - new Date(a.published_at ?? a.publishedAt))[0]

if (!releases.length) throw new Error("No releases to render")
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, "index.html"), renderPage(releases))
await writeFile(join(outDir, "feed.xml"), renderFeed(releases))
if (appRelease) {
  const slim = {
    tag: appRelease.tag_name ?? appRelease.tagName,
    assets: appRelease.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url ?? a.url })),
  }
  await writeFile(join(root, "docs", "release.json"), JSON.stringify(slim, null, 2) + "\n")
  console.log(`changelog :: wrote release.json (${slim.tag}, ${slim.assets.length} assets)`)
} else {
  console.log("changelog :: no release with installers in this input; release.json left as it is")
}
console.log(`changelog :: wrote ${releases.length} releases (latest ${releases[0].version})`)
