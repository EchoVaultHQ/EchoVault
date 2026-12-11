import { describe, it, expect } from "vitest"
import { THEMES, DEFAULT_THEME_ID, normalizeThemeId, schemeOf } from "./themes.js"

describe("themes registry", () => {
  it("lists the six themes in order", () => {
    expect(THEMES.map((t) => t.id)).toEqual([
      "obsidian",
      "paper",
      "amber",
      "midnight",
      "oled",
      "album",
    ])
  })

  it("gives every theme an i18n label key and preview colours", () => {
    for (const t of THEMES) {
      expect(t.labelKey.startsWith("settings.appearance.themes.")).toBe(true)
      expect(Object.keys(t.preview).sort()).toEqual(["accent", "bg", "surface", "text"])
    }
  })

  it("defaults to obsidian", () => {
    expect(DEFAULT_THEME_ID).toBe("obsidian")
  })

  it("normalizes legacy and unknown values", () => {
    expect(normalizeThemeId("dark")).toBe("obsidian")
    expect(normalizeThemeId("light")).toBe("paper")
    expect(normalizeThemeId("amber")).toBe("amber")
    expect(normalizeThemeId("neon")).toBe("obsidian")
    expect(normalizeThemeId(null)).toBe("obsidian")
    expect(normalizeThemeId(undefined)).toBe("obsidian")
  })

  it("reports the colour scheme of a theme", () => {
    expect(schemeOf("paper")).toBe("light")
    expect(schemeOf("oled")).toBe("dark")
    expect(schemeOf("bogus")).toBe("dark")
  })
})
