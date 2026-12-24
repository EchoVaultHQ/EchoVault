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
  // A handed-over card arrives from another page.
  await router.push(pending ? "/search" : "/")
  await router.push("/apple")
  const wrapper = mountWithPlugins(AppleMusicView, { router })
  await flushPromises()
  return { wrapper, appleStore, router }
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

  const hero = (wrapper) => wrapper.findComponent(AppleHero)
  const open = async (wrapper) => {
    await wrapper.findComponent({ name: "EntityCard" }).vm.$emit("open")
    await vi.waitFor(() => expect(wrapper.findComponent(AppleHero).exists()).toBe(true))
    await flushPromises()
  }

  it("leaves the back button to the top bar", async () => {
    const { wrapper } = await mountView()
    await open(wrapper)
    expect(hero(wrapper).find(".hero-back").exists()).toBe(false)
  })

  it("closes an opened card on history back and reopens it on forward", async () => {
    const { wrapper, router } = await mountView()
    await open(wrapper)
    router.back()
    await vi.waitFor(() => expect(hero(wrapper).exists()).toBe(false))
    expect(router.currentRoute.value.path).toBe("/apple")
    router.forward()
    await vi.waitFor(() => expect(hero(wrapper).exists()).toBe(true))
  })

  it("goes back to the page a handed-over card came from", async () => {
    const { router } = await mountView({ ...card })
    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/search"))
  })

  it("shows the browse page again when the Apple Music rail link is followed", async () => {
    const { wrapper, router } = await mountView()
    await open(wrapper)
    await router.push("/apple")
    await vi.waitFor(() => expect(hero(wrapper).exists()).toBe(false))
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
    const { wrapper, router } = await mountView({ ...card })
    await wrapper.find(".error-bar button").trigger("click")
    await flushPromises()
    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/search"))
  })
})
