import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useAccentStore, accentColors } from "./accent.js"

const inline = (n) => document.documentElement.style.getPropertyValue(n)

describe("useAccentStore", () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.style.removeProperty("--accent")
    document.documentElement.style.removeProperty("--accent-hover")
    document.documentElement.style.removeProperty("--hover-bg")
    setActivePinia(createPinia())
  })

  it("follows the theme accent when nothing is stored", () => {
    const store = useAccentStore()
    expect(store.accentColor).toBe("")
    expect(inline("--accent")).toBe("")
  })

  it("initializes from localStorage when a color is stored", () => {
    localStorage.setItem("accentColor", "#e67e22")
    const store = useAccentStore()
    expect(store.accentColor).toBe("#e67e22")
    expect(inline("--accent")).toBe("#e67e22")
  })

  it("setAccent updates state, localStorage and only --accent", () => {
    const store = useAccentStore()
    store.setAccent("#27ae60")
    expect(store.accentColor).toBe("#27ae60")
    expect(localStorage.getItem("accentColor")).toBe("#27ae60")
    expect(inline("--accent")).toBe("#27ae60")
    expect(inline("--accent-hover")).toBe("")
    expect(inline("--hover-bg")).toBe("")
  })

  it("resetAccent returns to the theme accent", () => {
    const store = useAccentStore()
    store.setAccent("#27ae60")
    store.resetAccent()
    expect(store.accentColor).toBe("")
    expect(localStorage.getItem("accentColor")).toBeNull()
    expect(inline("--accent")).toBe("")
  })

  it("exposes the fixed accentColors palette of 10", () => {
    expect(accentColors).toHaveLength(10)
    const keys = accentColors.map((c) => c.key)
    expect(keys).toContain("teal")
    expect(keys).toContain("amber")
    expect(keys).toContain("cyan")
  })
})
