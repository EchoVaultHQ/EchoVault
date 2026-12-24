import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useAppleStore } from "../store/apple.js"
import AppleHero from "./AppleHero.vue"
import AppleMusicView from "./AppleMusicView.vue"

const card = { id: "pl.1", type: "playlists", name: "Mix" }

async function mountView(pending = null) {
  setActivePinia(createPinia())
  const appleStore = useAppleStore()
  appleStore.pendingCard = pending
  const router = createTestRouter()
  const back = vi.spyOn(router, "back").mockImplementation(() => {})
  const wrapper = mountWithPlugins(AppleMusicView, { router })
  await flushPromises()
  return { wrapper, appleStore, back }
}

describe("AppleMusicView.vue", () => {
  beforeEach(() => {
    window.api.apple = {
      getStatus: vi.fn().mockResolvedValue({ supported: true, helperPresent: true, runtimeReady: true, signedIn: true }),
      onSetupProgress: vi.fn(() => () => {}),
      onAuthState: vi.fn(() => () => {}),
      getHome: vi.fn().mockResolvedValue({ shelves: [{ id: "s", title: "S", items: [card] }] }),
      getPlaylist: vi.fn().mockResolvedValue({ id: "pl.1", name: "Mix", tracks: [], next: null }),
    }
  })

  it("opens the pending card on mount", async () => {
    const { appleStore } = await mountView({ ...card })
    expect(window.api.apple.getPlaylist).toHaveBeenCalledWith("pl.1")
    expect(appleStore.pendingCard).toBe(null)
  })

  it("goes back to the previous route from a handed-over card", async () => {
    const { wrapper, back } = await mountView({ ...card })
    wrapper.findComponent(AppleHero).vm.$emit("back")
    expect(back).toHaveBeenCalledTimes(1)
  })

  it("stays on the page when backing out of a card opened here", async () => {
    const { wrapper, back } = await mountView()
    await wrapper.findComponent({ name: "EntityCard" }).vm.$emit("open")
    await flushPromises()
    wrapper.findComponent(AppleHero).vm.$emit("back")
    expect(back).not.toHaveBeenCalled()
  })
})

describe("AppleMusicView.vue tabs", () => {
  it("has only Home and Library tabs", async () => {
    window.api.apple = {
      getStatus: vi.fn().mockResolvedValue({ signedIn: true }),
      onSetupProgress: vi.fn(() => () => {}),
      onAuthState: vi.fn(() => () => {}),
      getHome: vi.fn().mockResolvedValue({ shelves: [] }),
    }
    const { wrapper } = await mountView()
    expect(wrapper.findComponent({ name: "Tabs" }).props("items").map((i) => i.id)).toEqual(["home", "library"])
  })
})

describe("AppleMusicView.vue retry", () => {
  it("still returns to search after a failed open and retry", async () => {
    window.api.apple = {
      getStatus: vi.fn().mockResolvedValue({ supported: true, helperPresent: true, runtimeReady: true, signedIn: true }),
      onSetupProgress: vi.fn(() => () => {}),
      onAuthState: vi.fn(() => () => {}),
      getHome: vi.fn().mockResolvedValue({ shelves: [] }),
      getPlaylist: vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ name: "Mix", tracks: [], next: null }),
    }
    const { wrapper, back } = await mountView({ ...card })
    await wrapper.find(".error-bar button").trigger("click")
    await flushPromises()
    wrapper.findComponent(AppleHero).vm.$emit("back")
    expect(back).toHaveBeenCalledTimes(1)
  })
})
