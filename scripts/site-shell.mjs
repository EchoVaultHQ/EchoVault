// Gives a sub-page (roadmap, changelog) the home page's header, footer and styles, so docs/index.html is the one place
// to edit them. build-changelog.mjs calls this; after editing the home header or footer, run
// `node scripts/site-shell.mjs docs/roadmap/index.html` for the hand-written pages.
import { readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

const home = await readFile(new URL("../docs/index.html", import.meta.url), "utf8")
const part = (re) => home.match(re)[0]
// links are written relative to docs/; sub-pages sit one folder down
const nested = (html) =>
  html
    .replace(/href="#top"( aria-label)/g, 'href="../"$1')
    .replace(/href="#(?!top")/g, 'href="../#')
    .replace(/(href|src)="\.\//g, '$1="../')
const header = nested(part(/<header class="site-nav">[\s\S]*?<\/header>/))
// the footer finale is home only: it needs footer.js
const footer = nested(part(/<footer class="site-footer"[\s\S]*?<\/footer>/).replace(/\s*<div class="wave-stage"[\s\S]*?<\/div>/, ""))

export function siteShell(page, section) {
  return page
    .replace(/<header class="site-nav">[\s\S]*?<\/header>/, () =>
      header.replace(`href="../${section}/"`, `href="../${section}/" aria-current="page"`),
    )
    .replace(/<footer class="(cl-footer|site-footer)"[\s\S]*?<\/footer>/, () => footer)
    .replace(/<body class="(?!home )/, '<body class="home ')
    .replace(/(<body[^>]*>\n)(?!\s*<div class="h-glow")/, '$1    <div class="h-glow" aria-hidden="true"></div>\n')
    .replace(/(\n\s*<link rel="icon")/, (m) =>
      page.includes("../home.css") ? m : `\n    <link rel="stylesheet" href="../home.css" />${m}`,
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const file of process.argv.slice(2)) {
    const section = file.includes("roadmap") ? "roadmap" : "changelog"
    await writeFile(file, siteShell(await readFile(file, "utf8"), section))
  }
}
