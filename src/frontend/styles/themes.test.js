import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { THEMES } from "../utils/themes.js"

const here = import.meta.dirname
const frontendRoot = join(here, "..")
const read = (f) => readFileSync(join(here, f), "utf8")

const SEMANTIC_TOKENS = [
  "--surface-0", "--surface-1", "--surface-2", "--surface-3", "--surface-glass",
  "--text-primary", "--text-secondary", "--text-tertiary",
  "--border-subtle", "--border-strong",
  "--accent", "--accent-contrast", "--accent-hover", "--accent-soft", "--focus-ring",
  "--danger", "--success", "--meter-low", "--meter-mid", "--meter-peak",
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if ([".vue", ".css"].includes(extname(p))) out.push(p)
  }
  return out
}

describe("themes.css", () => {
  const css = read("themes.css")

  for (const { id } of THEMES) {
    it(`defines every semantic token for ${id}`, () => {
      const m = css.match(new RegExp(`:root\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`))
      expect(m, `block for ${id}`).toBeTruthy()
      for (const token of SEMANTIC_TOKENS) {
        expect(m[1], `${id} ${token}`).toMatch(new RegExp(`${token}\\s*:`))
      }
    })
  }
})

describe("legacy-aliases.css", () => {
  it("defines every legacy variable still used by components", () => {
    const aliases = read("legacy-aliases.css")
    const legacy = /var\(--(bg-color|content-bg|side-nav-bg|footer-bg|topbar-bg|search-bar-color|text-color|muted-text|border-color|hover-bg)\b/g
    const used = new Set()
    for (const f of walk(frontendRoot)) {
      for (const m of readFileSync(f, "utf8").matchAll(legacy)) used.add(m[1])
    }
    expect(used.size).toBeGreaterThan(0)
    for (const name of used) expect(aliases, name).toMatch(new RegExp(`--${name}\\s*:`))
  })
})

describe("scheme selectors", () => {
  it("no stylesheet keys on data-theme=dark|light any more", () => {
    const offenders = walk(frontendRoot).filter(
      (f) => !f.endsWith(".test.js") && /data-theme="(dark|light)"/.test(readFileSync(f, "utf8"))
    )
    expect(offenders).toEqual([])
  })
})

describe("album theme and properties", () => {
  it("album surfaces and accent come from the --album-* variables", () => {
    const css = read("themes.css")
    const m = css.match(/:root\[data-theme="album"\]\s*\{([^}]*)\}/)
    expect(m[1]).toContain("--surface-0: var(--album-s0)")
    expect(m[1]).toContain("--surface-3: var(--album-s3)")
    expect(m[1]).toMatch(/--accent:\s*var\(--album-accent\)\s*!important/)
  })

  it("album.css registers the six animatable properties", () => {
    const css = read("album.css")
    for (const n of ["accent", "accent-contrast", "s0", "s1", "s2", "s3"]) {
      expect(css).toMatch(new RegExp(`@property --album-${n}\\s*\\{`))
    }
  })
})
