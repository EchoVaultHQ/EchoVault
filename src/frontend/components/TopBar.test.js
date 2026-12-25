import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useAppleStore } from "../store/apple.js"
import { useSearchStore } from "../store/search.js"
import CommandMenu from "./ui/CommandMenu.vue"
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
    { path: "/settings", component: page },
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

describe("TopBar.vue command menu", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it("opens with one Commands row, and lists every command only when asked", async () => {
    const { wrapper } = await mountBar({ attach: true })
    const input = wrapper.find("#global-search-input")
    await input.trigger("focus")
    const menu = wrapper.findComponent(CommandMenu)
    expect(menu.props("items").map((i) => i.id)).toEqual(["commands"])
    await input.trigger("keydown", { key: "Enter" })
    await flushPromises()
    expect(input.element.value).toBe(">")
    expect(menu.props("open")).toBe(true)
    expect(menu.props("items").length).toBeGreaterThan(8)
    wrapper.unmount()
  })
})

describe("TopBar.vue Apple suggestions", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })
  afterEach(() => delete window.api.apple)

  async function setup(getSuggestions, signedIn = true) {
    window.api.apple = {
      getStatus: vi.fn().mockResolvedValue({ signedIn }),
      onSetupProgress: vi.fn(() => () => {}),
      onAuthState: vi.fn(() => () => {}),
      getSuggestions,
    }
    const bar = await mountBar()
    // Held now: an earlier test's delayed search can switch Pinia's active store mid-test.
    const store = useSearchStore()
    const input = bar.wrapper.find("#global-search-input")
    await input.trigger("focus")
    const type = async (text) => {
      await input.setValue(text)
      await wait(220)
      await flushPromises()
    }
    const menu = () => bar.wrapper.findComponent(CommandMenu)
    return { ...bar, store, input, type, menu }
  }
  const terms = () => vi.fn().mockResolvedValue(["abba", "abbey road", "c", "d", "e", "f", "g", "h", "i"])

  it("suggests from 2 characters, at most 7", async () => {
    const get = terms()
    const { type, menu } = await setup(get)
    await type("a")
    expect(get).not.toHaveBeenCalled()
    await type("ab")
    expect(menu().props("open")).toBe(true)
    expect(menu().props("items").map((i) => i.label)).toEqual(["abba", "abbey road", "c", "d", "e", "f", "g"])
    expect(menu().props("active")).toBe(-1)
  })

  it("does not ask when Apple Music is not connected", async () => {
    const get = terms()
    const { type } = await setup(get, false)
    await type("ab")
    expect(get).not.toHaveBeenCalled()
  })

  it("picks a suggestion with arrow and Enter", async () => {
    const { type, input, menu, router } = await setup(terms())
    await type("ab")
    await input.trigger("keydown", { key: "ArrowDown" })
    await input.trigger("keydown", { key: "Enter" })
    await flushPromises()
    expect(input.element.value).toBe("abba")
    expect(useSearchStore().query).toBe("abba")
    expect(router.currentRoute.value.path).toBe("/search")
    expect(menu().props("open")).toBe(false)
  })

  it("searches the typed text on Enter with nothing highlighted", async () => {
    const { type, input, menu } = await setup(terms())
    await type("ab")
    await input.trigger("keydown", { key: "Enter" })
    expect(useSearchStore().query).toBe("ab")
    expect(menu().props("open")).toBe(false)
  })

  it("closes on Escape and keeps the text", async () => {
    const { type, input, menu } = await setup(terms())
    await type("ab")
    await input.trigger("keydown", { key: "Escape" })
    await input.trigger("keyup", { key: "Escape" })
    expect(menu().props("open")).toBe(false)
    expect(input.element.value).toBe("ab")
  })

  it("ignores a late suggestion answer", async () => {
    let resolveOld
    const get = vi.fn((q) => (q === "ab" ? new Promise((r) => (resolveOld = r)) : Promise.resolve(["new"])))
    const { type, menu } = await setup(get)
    await type("ab")
    await type("abc")
    resolveOld(["old"])
    await flushPromises()
    expect(menu().props("items").map((i) => i.label)).toEqual(["new"])
  })

  it("drops the highlight when a new list arrives", async () => {
    const get = vi.fn((q) => Promise.resolve(q === "ta" ? ["a", "b", "c"] : ["x"]))
    const { type, input, menu } = await setup(get)
    await type("ta")
    await input.setValue("tay") // old list still shown while this is pending
    await input.trigger("keydown", { key: "ArrowDown" })
    await input.trigger("keydown", { key: "ArrowDown" })
    await wait(220)
    await flushPromises()
    expect(menu().props("active")).toBe(-1)
  })

  it("ignores Enter while an input method is composing", async () => {
    const { type, input, store } = await setup(terms())
    await type("ab")
    input.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }))
    expect(store.query).toBe("")
  })
})

describe("TopBar.vue failed suggestions", () => {
  afterEach(() => delete window.api.apple)

  it("drops the old list when the next request fails", async () => {
    setActivePinia(createPinia())
    window.api.apple = {
      getStatus: vi.fn().mockResolvedValue({ signedIn: true }),
      onSetupProgress: vi.fn(() => () => {}),
      onAuthState: vi.fn(() => () => {}),
      getSuggestions: vi.fn().mockResolvedValueOnce(["old"]).mockRejectedValue(new Error("boom")),
    }
    const { wrapper } = await mountBar()
    const input = wrapper.find("#global-search-input")
    await input.trigger("focus")
    for (const text of ["ab", "abc"]) {
      await input.setValue(text)
      await wait(220)
      await flushPromises()
    }
    expect(wrapper.findComponent(CommandMenu).props("open")).toBe(false)
  })

  it("searches settings on the settings page and jumps there, not to library search", async () => {
    const { wrapper, router } = await mountBar()
    await router.push("/settings")
    await flushPromises()
    const input = wrapper.find("#global-search-input")
    expect(input.attributes("placeholder")).toBe("Search settings")
    await input.trigger("focus")
    await input.setValue("equalizer")
    await wait(450)
    expect(router.currentRoute.value.path).toBe("/settings")
    await input.trigger("keydown", { key: "Enter" })
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: "playback", view: "equalizer", focus: "equalizer" })
    expect(input.element.value).toBe("")
  })

  it("finds settings from anywhere with >, without opening library search", async () => {
    const { wrapper, router } = await mountBar()
    const input = wrapper.find("#global-search-input")
    await input.trigger("focus")
    await input.setValue("> accent")
    await wait(450)
    expect(router.currentRoute.value.path).toBe("/")
    expect(wrapper.findComponent(CommandMenu).props("items").map((i) => i.id)).toContain("setting-accent")
  })
})

describe("TopBar YouTube suggestions", () => {
  it("suggests YouTube searches without an Apple sign-in", async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    window.api.youtube = { suggest: vi.fn(async () => ({ ok: true, data: ["coldplay yellow"] })) }
    const wrapper = mountWithPlugins(TopBar, { attachTo: document.body })
    const input = wrapper.find("#global-search-input")
    await input.trigger("focus")
    await input.setValue("cold")
    await input.trigger("input")
    await vi.advanceTimersByTimeAsync(1000)
    expect(document.body.textContent).toContain("coldplay yellow")
    wrapper.unmount()
    delete window.api.youtube
    vi.useRealTimers()
  })
})
