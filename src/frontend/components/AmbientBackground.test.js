import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mount } from "@vue/test-utils"
import { useDynamicColorStore } from "../store/dynamicColor.js"
import AmbientBackground from "./AmbientBackground.vue"

const palette = { vibrant: { r: 200, g: 40, b: 40 }, muted: { r: 1, g: 1, b: 1 }, dark: { r: 1, g: 1, b: 1 }, avg: { r: 1, g: 1, b: 1 } }

describe("AmbientBackground", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("is hidden aria-wise and inert", () => {
    const w = mount(AmbientBackground)
    expect(w.attributes("aria-hidden")).toBe("true")
  })

  it("is off without a palette", () => {
    const w = mount(AmbientBackground)
    expect(w.classes()).not.toContain("on")
  })

  it("turns on when a palette exists and ambient is enabled", async () => {
    const w = mount(AmbientBackground)
    useDynamicColorStore().palette = palette
    await w.vm.$nextTick()
    expect(w.classes()).toContain("on")
  })

  it("stays off when ambient is disabled", async () => {
    const w = mount(AmbientBackground)
    const store = useDynamicColorStore()
    store.palette = palette
    store.setAmbient(false)
    await w.vm.$nextTick()
    expect(w.classes()).not.toContain("on")
  })
})
