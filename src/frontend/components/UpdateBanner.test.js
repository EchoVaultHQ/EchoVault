import { describe, it, expect, beforeEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { useUpdateStore } from "../store/update.js"
import UpdateBanner from "./UpdateBanner.vue"

const DISMISSED_KEY = "echovault-dismissed-update"

describe("UpdateBanner", () => {
  let update
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    update = useUpdateStore()
    window.api.openExternal = vi.fn()
  })

  const mount = () => mountWithPlugins(UpdateBanner)

  it("shows nothing until an update is found", () => {
    expect(mount().find(".update-banner").exists()).toBe(false)
  })

  it("announces the new version with a Download and a Dismiss button", () => {
    update.setResult({ available: true, version: "2.9.0-beta", url: "https://example.test/r" })
    const w = mount()
    expect(w.find(".update-banner").attributes("role")).toBe("status")
    expect(w.text()).toContain("EchoVault v2.9.0-beta is available")
    const buttons = w.findAll("button")
    expect(buttons.map((b) => b.text())).toEqual(["Download", "Dismiss"])
  })

  it("opens the release page from Download", async () => {
    update.setResult({ available: true, version: "2.9.0-beta", url: "https://example.test/r" })
    const w = mount()
    await w.findAll("button")[0].trigger("click")
    expect(window.api.openExternal).toHaveBeenCalledWith("https://example.test/r")
  })

  it("downloads in the app, then restarts into the update", async () => {
    window.api.downloadUpdate = vi.fn().mockResolvedValue({ success: true })
    window.api.installUpdate = vi.fn()
    update.setResult({ available: true, installable: true, version: "2.9.0-beta", url: "u" })
    const w = mount()
    await w.findAll("button")[0].trigger("click")
    await flushPromises()
    expect(w.findAll("button")[0].text()).toBe("Restart to update")
    await w.findAll("button")[0].trigger("click")
    expect(window.api.installUpdate).toHaveBeenCalled()
    expect(window.api.openExternal).not.toHaveBeenCalled()
  })

  it("falls back to the release page when the download fails", async () => {
    window.api.downloadUpdate = vi.fn().mockResolvedValue({ success: false })
    update.setResult({ available: true, installable: true, version: "2.9.0-beta", url: "u" })
    const w = mount()
    await w.findAll("button")[0].trigger("click")
    await flushPromises()
    await w.findAll("button")[0].trigger("click")
    expect(window.api.openExternal).toHaveBeenCalledWith("u")
  })

  it("hides on Dismiss and remembers that version", async () => {
    update.setResult({ available: true, version: "2.9.0-beta", url: "u" })
    const w = mount()
    await w.findAll("button")[1].trigger("click")
    await w.vm.$nextTick()
    expect(localStorage.getItem(DISMISSED_KEY)).toBe("2.9.0-beta")
    expect(mount().find(".update-banner").exists()).toBe(false)
  })

  it("shows again for a newer version than the one dismissed", () => {
    localStorage.setItem(DISMISSED_KEY, "2.9.0-beta")
    update.setResult({ available: true, version: "2.9.1-beta", url: "u" })
    expect(mount().find(".update-banner").exists()).toBe(true)
  })

  // The old banner painted white text and buttons over the theme's accent, which
  // is near white in Obsidian: both buttons were unreadable (1.2:1).
  const themes = readFileSync(`${process.cwd()}/src/frontend/styles/themes.css`, "utf8")
  const token = (theme, name) =>
    themes.match(new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`))[1].match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))[1]
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  it.each(["obsidian", "paper", "amber", "midnight", "oled"])(
    "keeps the message readable and the Download text visible in %s",
    (theme) => {
      // the message is text-primary on the glass card, which is the canvas colour at 70%
      expect(contrast(token(theme, "--text-primary"), token(theme, "--surface-0"))).toBeGreaterThan(7)
      // Download is the primary button: accent-contrast text on the accent fill
      expect(contrast(token(theme, "--accent-contrast"), token(theme, "--accent"))).toBeGreaterThan(3)
    }
  )

  it("uses theme colours only, never fixed white", () => {
    const css = readFileSync(`${process.cwd()}/src/frontend/components/UpdateBanner.vue`, "utf8")
      .split("<style")[1]
    expect(css).not.toMatch(/\b(white|#fff|#ffffff)\b/i)
    expect(css).not.toMatch(/rgba\(255,\s*255,\s*255/)
    expect(css).toContain("var(--surface-glass)")
    expect(css).toContain("var(--text-primary)")
  })
})
