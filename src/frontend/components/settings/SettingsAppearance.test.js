import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { useThemeStore } from "../../store/theme.js"
import { useMotionStore } from "../../store/motion.js"
import { useAccentStore } from "../../store/accent.js"
import { useDynamicColorStore } from "../../store/dynamicColor.js"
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
    expect(amber.find(".theme-preview").attributes("style")).toContain("rgb(13, 9, 6)")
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
    await wrapper.findAll('[role="switch"]')[1].trigger("click") // [0] is ambient
    expect(useMotionStore().reduceMotion).toBe(true)
  })

  it("the accent reset button returns to the theme accent", async () => {
    const accent = useAccentStore()
    accent.setAccent("#27ae60")
    const wrapper = mountWithPlugins(SettingsAppearance)
    await wrapper.find(".accent-reset").trigger("click")
    expect(accent.accentColor).toBe("")
  })

  it("the ambient switch updates the dynamic colour store", async () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    const switches = wrapper.findAll('[role="switch"]')
    expect(switches).toHaveLength(2)
    await wrapper.find(".ambient-row [role='switch']").trigger("click")
    expect(useDynamicColorStore().ambientEnabled).toBe(false)
  })

  it("disables the accent swatches with a note under the Album theme", async () => {
    useThemeStore().setTheme("album")
    const accent = useAccentStore()
    const wrapper = mountWithPlugins(SettingsAppearance)
    expect(wrapper.find(".color-grid").classes()).toContain("disabled")
    expect(wrapper.find(".accent-album-note").exists()).toBe(true)
    await wrapper.find(".color-swatch").trigger("click")
    expect(accent.accentColor).toBe("")
  })

  it("shows no note and allows swatches under other themes", async () => {
    useThemeStore().setTheme("obsidian")
    const accent = useAccentStore()
    const wrapper = mountWithPlugins(SettingsAppearance)
    expect(wrapper.find(".accent-album-note").exists()).toBe(false)
    await wrapper.find(".color-swatch").trigger("click")
    expect(accent.accentColor).not.toBe("")
  })
})

describe("SettingsAppearance.vue accessibility", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("exposes themes and accents as radio groups with a single Tab stop each", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    const groups = wrapper.findAll('[role="radiogroup"]')
    expect(groups).toHaveLength(2)
    for (const g of groups) {
      const radios = g.findAll('[role="radio"]')
      expect(radios.filter((r) => r.attributes("tabindex") === "0")).toHaveLength(1)
    }
  })

  it("makes every accent swatch a labelled button", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    const swatches = wrapper.findAll(".color-swatch")
    expect(swatches).toHaveLength(10)
    expect(swatches.every((s) => s.element.tagName === "BUTTON")).toBe(true)
    expect(swatches.map((s) => s.attributes("aria-label"))).toContain("Blue")
  })

  it("marks the selected accent with aria-checked and picks with the keyboard", async () => {
    const wrapper = mountWithPlugins(SettingsAppearance, { attachTo: document.body })
    const first = wrapper.findAll(".color-swatch")[0]
    first.element.focus()
    await first.trigger("keydown", { key: "ArrowRight" })
    const accent = useAccentStore()
    expect(accent.accentColor).toBe(accent.accentColors[1].value)
    expect(wrapper.findAll(".color-swatch")[1].attributes("aria-checked")).toBe("true")
    wrapper.unmount()
  })

  it("disables the swatches for assistive tech under the Album theme", () => {
    useThemeStore().setTheme("album")
    const wrapper = mountWithPlugins(SettingsAppearance)
    expect(wrapper.find(".color-grid").attributes("aria-disabled")).toBe("true")
    expect(wrapper.findAll(".color-swatch").every((s) => s.attributes("disabled") !== undefined)).toBe(true)
  })

  it("uses a readable check colour on light and dark swatches", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    const classes = wrapper.findAll(".color-swatch").map((s) => s.classes().filter((c) => c.startsWith("on-"))[0])
    expect(classes).toContain("on-light") // amber / cyan
    expect(classes).toContain("on-dark") // purple / red
  })

  it("labels the switches by their visible text", () => {
    const wrapper = mountWithPlugins(SettingsAppearance)
    expect(wrapper.findAll('[role="switch"]').every((s) => s.attributes("aria-labelledby"))).toBe(true)
  })
})
