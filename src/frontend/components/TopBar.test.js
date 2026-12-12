import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import TopBar from "./TopBar.vue"

const page = { template: "<div/>" }
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms))

async function mountBar({ platform = "linux", attach = false } = {}) {
  window.history.replaceState(null, "")
  window.api.platform = platform
  const router = createTestRouter([
    { path: "/", component: page },
    { path: "/songs", component: page },
    { path: "/artists", component: page },
    { path: "/search", component: page },
  ])
  router.push("/")
  await router.isReady()
  const wrapper = mountWithPlugins(TopBar, { router, attachTo: attach ? document.body : undefined })
  await flushPromises()
  return { wrapper, router }
}

describe("TopBar.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    window.api.platform = "linux"
  })

  it("has back and forward buttons, both disabled with no history", async () => {
    const { wrapper } = await mountBar()
    expect(wrapper.find(".nav-back").attributes("disabled")).toBeDefined()
    expect(wrapper.find(".nav-forward").attributes("disabled")).toBeDefined()
    expect(wrapper.find(".nav-back").attributes("aria-label")).toBe("Back")
    expect(wrapper.find(".nav-forward").attributes("aria-label")).toBe("Forward")
  })

  it("enables back after navigating, forward only after going back", async () => {
    const { wrapper, router } = await mountBar()
    await router.push("/songs")
    await flushPromises()
    expect(wrapper.find(".nav-back").attributes("disabled")).toBeUndefined()
    expect(wrapper.find(".nav-forward").attributes("disabled")).toBeDefined()
    router.back()
    await wait()
    await flushPromises()
    expect(wrapper.find(".nav-forward").attributes("disabled")).toBeUndefined()
  })

  it("buttons delegate to router.back / router.forward", async () => {
    const { wrapper, router } = await mountBar()
    await router.push("/songs")
    await flushPromises()
    const back = vi.spyOn(router, "back")
    await wrapper.find(".nav-back").trigger("click")
    expect(back).toHaveBeenCalledOnce()
    await wait()
    await flushPromises()
    const fwd = vi.spyOn(router, "forward")
    await wrapper.find(".nav-forward").trigger("click")
    expect(fwd).toHaveBeenCalledOnce()
  })

  it("shows a Ctrl K hint that hides once the user types", async () => {
    const { wrapper } = await mountBar()
    expect(wrapper.find(".kbd-hint").text()).toContain("Ctrl")
    await wrapper.find("#global-search-input").setValue("abc")
    expect(wrapper.find(".kbd-hint").exists()).toBe(false)
  })

  it("uses the Command symbol on macOS", async () => {
    const { wrapper } = await mountBar({ platform: "darwin" })
    expect(wrapper.find(".kbd-hint").text()).toContain("⌘")
  })

  it("Ctrl+K focuses the search input", async () => {
    const { wrapper } = await mountBar({ attach: true })
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }))
    expect(document.activeElement).toBe(wrapper.find("#global-search-input").element)
    wrapper.unmount()
  })
})
