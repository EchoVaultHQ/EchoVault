import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const here = import.meta.dirname
const read = (...p) => readFileSync(join(here, ...p), "utf8")

describe("typography", () => {
  it("renderer bundles Geist (matching the reference sites) and no longer imports Inter or Instrument Serif", () => {
    const src = read("..", "..", "renderer.js")
    expect(src).not.toContain("@fontsource/inter")
    expect(src).not.toContain("@fontsource/instrument-serif")
    expect(src).toContain("@fontsource/geist-sans")
    expect(src).toContain("@fontsource/geist-mono")
  })

  it("display face is the reference editorial serif stack (Iowan / Charter / Georgia)", () => {
    const m = read("tokens.css").match(/--font-display\s*:([^;]*);/)
    expect(m[1]).toMatch(/Iowan Old Style[\s\S]*Charter[\s\S]*Georgia/)
  })

  it("display stack ends in a real serif, never system-ui (often sans or mono on Linux)", () => {
    const m = read("tokens.css").match(/--font-display\s*:([^;]*);/)
    expect(m[1]).not.toContain("system-ui")
    expect(m[1]).toMatch(/Georgia[\s\S]*"Noto Serif"[\s\S]*serif$/)
  })

  it("defines three font tokens that all fall back to a CJK face", () => {
    const tokens = read("tokens.css")
    for (const t of ["--font-display", "--font-ui", "--font-mono"]) {
      const m = tokens.match(new RegExp(`${t}\\s*:([^;]*);`))
      expect(m, t).toBeTruthy()
      expect(m[1]).toContain('"Noto Sans JP"')
    }
  })

  it("defines the type utility classes", () => {
    const css = read("typography.css")
    for (const c of ["t-display-xl", "t-display-lg", "t-title", "t-body", "t-caption", "t-mono"]) {
      expect(css).toContain(`.${c}`)
    }
    expect(css).toMatch(/tabular-nums/)
  })

  it("applies the UI font globally", () => {
    expect(read("base.css")).toContain("var(--font-ui)")
  })
})
