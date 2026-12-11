import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { useThemeStore } from "../../store/theme.js"
import { useMotionStore } from "../../store/motion.js"
import { useAccentStore } from "../../store/accent.js"
import SettingsAppearance from "./SettingsAppearance.vue"

describe("SettingsAppearance.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("renders one card per theme", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    expect(wrapper.findAll(".theme-card")).toHaveLength(6)
  })

  it("shows the preview colours on each card", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    const amber = wrapper.find('[data-theme-id="amber"]')
    expect(amber.find(".theme-preview").attributes("style")).toContain("rgb(18, 16, 12)")
  })

  it("clicking a card selects that theme and marks it active", async () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    await wrapper.find('[data-theme-id="amber"]').trigger("click")
    expect(useThemeStore().themeId).toBe("amber")
    expect(wrapper.find('[data-theme-id="amber"]').classes()).toContain("active")
    expect(wrapper.find('[data-theme-id="obsidian"]').classes()).not.toContain("active")
  })

  it("toggling reduce motion updates the motion store", async () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    await wrapper.find('[role="switch"]').trigger("click")
    expect(useMotionStore().reduceMotion).toBe(true)
  })

  it("the accent reset button returns to the theme accent", async () => {
    const accent = useAccentStore()
    accent.setAccent("#27ae60")
    const wrapper = mountWithPlugins(SettingsAppearance)
    await wrapper.find(".accent-reset").trigger("click")
    expect(accent.accentColor).toBe("")
  })
})
