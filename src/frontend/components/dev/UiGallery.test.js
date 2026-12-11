import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { useThemeStore } from "../../store/theme.js"
import UiGallery from "./UiGallery.vue"

describe("UiGallery", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("renders the primitives", () => {
    const w = mountWithPlugins(UiGallery)
    expect(w.findAllComponents({ name: "Cover" })).toHaveLength(1)
    expect(w.findAllComponents({ name: "Slider" }).length).toBeGreaterThanOrEqual(1)
    const tiers = w.findAll(".format-badge").map((b) => b.classes().find((c) => c.startsWith("tier-")))
    expect(tiers).toEqual(expect.arrayContaining(["tier-hires", "tier-lossless", "tier-lossy"]))
  })

  it("has a switch button per theme that changes the active theme", async () => {
    const w = mountWithPlugins(UiGallery)
    const buttons = w.findAll(".theme-switch")
    expect(buttons).toHaveLength(6)
    await w.find('.theme-switch[data-theme-id="midnight"]').trigger("click")
    expect(useThemeStore().themeId).toBe("midnight")
  })
})
