import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useThemeStore } from "./theme.js"

const attr = (n) => document.documentElement.getAttribute(n)

describe("useThemeStore", () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute("data-theme")
    document.documentElement.removeAttribute("data-scheme")
    setActivePinia(createPinia())
  })

  it("migrates a stored legacy 'dark' to obsidian", () => {
    localStorage.setItem("theme", "dark")
    const store = useThemeStore()
    expect(store.themeId).toBe("obsidian")
    expect(store.theme).toBe("dark")
    expect(attr("data-theme")).toBe("obsidian")
    expect(attr("data-scheme")).toBe("dark")
  })

  it("migrates a stored legacy 'light' to paper", () => {
    localStorage.setItem("theme", "light")
    const store = useThemeStore()
    expect(store.themeId).toBe("paper")
    expect(attr("data-scheme")).toBe("light")
  })

  it("falls back to obsidian for an unknown stored value", () => {
    localStorage.setItem("theme", "neon")
    const store = useThemeStore()
    expect(store.themeId).toBe("obsidian")
    expect(attr("data-theme")).toBe("obsidian")
  })

  it("uses system dark preference when nothing is stored", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })))
    expect(useThemeStore().themeId).toBe("obsidian")
    vi.unstubAllGlobals()
  })

  it("falls back to paper when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined)
    expect(useThemeStore().themeId).toBe("paper")
    vi.unstubAllGlobals()
  })

  it("setTheme updates state, localStorage and DOM", () => {
    const store = useThemeStore()
    store.setTheme("amber")
    expect(store.themeId).toBe("amber")
    expect(localStorage.getItem("theme")).toBe("amber")
    expect(attr("data-theme")).toBe("amber")
    expect(attr("data-scheme")).toBe("dark")
  })

  it("setTheme ignores unknown ids", () => {
    const store = useThemeStore()
    store.setTheme("amber")
    store.setTheme("bogus")
    expect(store.themeId).toBe("amber")
  })

  it("toggleTheme flips scheme", () => {
    const store = useThemeStore()
    store.setTheme("obsidian")
    store.toggleTheme()
    expect(store.themeId).toBe("paper")
    store.toggleTheme()
    expect(store.themeId).toBe("obsidian")
    store.setTheme("amber")
    store.toggleTheme()
    expect(store.themeId).toBe("paper")
  })
})
