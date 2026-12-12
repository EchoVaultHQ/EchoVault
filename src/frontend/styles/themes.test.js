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

describe("pure black", () => {
  const block = (id) => read("themes.css").match(new RegExp(`:root\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`))[1]
  const val = (css, name) => css.match(new RegExp(`${name}:\\s*([^;]+);`))[1].trim()
  const neutral = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    return Math.max(r, g, b) - Math.min(r, g, b) <= 2
  }

  it("obsidian canvas is #000000 and every surface is neutral grey", () => {
    const css = block("obsidian")
    expect(val(css, "--surface-0")).toBe("#000000")
    for (const n of ["--surface-1", "--surface-2", "--surface-3", "--text-primary", "--border-subtle"]) {
      expect(neutral(val(css, n)), n).toBe(true)
    }
  })

  it("oled is also pure black but separates panels with visible hairlines instead of fills", () => {
    const css = block("oled")
    expect(val(css, "--surface-0")).toBe("#000000")
    expect(val(css, "--surface-1")).toBe("#000000")
    expect(val(css, "--border-subtle")).not.toBe(val(block("obsidian"), "--border-subtle"))
  })

  it("album canvas is pure black while its cards stay tinted", () => {
    const album = read("album.css")
    expect(album).toMatch(/@property --album-s0[^}]*initial-value:\s*#000000/)
  })

  it("base.css applies border-box to everything", () => {
    expect(read("base.css")).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{[^}]*box-sizing:\s*border-box/)
  })
})

describe("floating-card shell", () => {
  const app = () => readFileSync(join(here, "..", "App.vue"), "utf8")

  it("defines one gutter token", () => {
    expect(read("tokens.css")).toMatch(/--gutter:\s*8px/)
  })

  it("sidebar, content and right panel are rounded cards separated by the gutter", () => {
    const css = app().slice(app().indexOf("<style>"))
    expect(css).toMatch(/\.main-layout\s*>\s*\.content-area,[\s\S]*?\.right-panel\s*\{[^}]*border-radius:\s*var\(--radius-lg\)/)
    expect(css).toMatch(/margin-bottom:\s*var\(--gutter\)/)
  })

  it("scrollbar tracks are transparent so cards stay clean", () => {
    expect(read("base.css")).toMatch(/::-webkit-scrollbar-track\s*\{[^}]*background:\s*transparent/)
  })
})

describe("shell scrolling", () => {
  const css = () => {
    const src = readFileSync(join(here, "..", "App.vue"), "utf8")
    return src.slice(src.indexOf("<style>"))
  }

  it("the content card scrolls vertically (no later, stronger rule may clip it)", () => {
    const rules = [...css().matchAll(/([^{}]+)\{([^}]*)\}/g)]
    const hits = rules.filter(([, sel]) => /\.content-area\s*$/.test(sel.trim().split(",").pop().trim()) || /\.content-area\s*,/.test(sel))
    const overflowRules = hits.filter(([, , body]) => /overflow(-y)?\s*:/.test(body))
    // every rule that targets the content card and sets overflow must allow scrolling
    for (const [, sel, body] of overflowRules) {
      expect(body, sel).not.toMatch(/overflow\s*:\s*hidden/)
    }
    expect(overflowRules.some(([, , body]) => /overflow-y\s*:\s*auto/.test(body))).toBe(true)
  })
})
