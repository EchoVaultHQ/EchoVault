import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { createTestRouter } from "../../test-helpers.js"
import SettingsConnectors from "./SettingsConnectors.vue"

// what the top bar's arrow does; hash history answers with a popstate
const goBack = (wrapper) =>
  new Promise((resolve) => {
    const stop = wrapper.vm.$router.afterEach(() => (stop(), resolve()))
    wrapper.vm.$router.back()
  })

async function mountAt(url = "/settings?tab=connectors") {
  const router = createTestRouter()
  router.push(url)
  await router.isReady()
  const wrapper = mountWithPlugins(SettingsConnectors, { router })
  await flushPromises()
  return { wrapper, router }
}

describe("SettingsConnectors.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.lastfmGetStatus.mockResolvedValue({ hasCredentials: true, connected: true, username: "royal", scrobblingEnabled: false })
  })

  it("keeps online lyrics off until the user turns them on, and says what is sent", async () => {
    const { wrapper } = await mountAt()
    const sw = wrapper.find('[aria-labelledby="lyrics-label"]')
    expect(sw.attributes("aria-checked")).toBe("false")
    expect(wrapper.text()).toContain("Sends the track title, artist, album and length to lrclib.net")
    await sw.trigger("click")
    expect(localStorage.getItem("fetchLyricsOnline")).toBe("true")
  })

  it("lists each service with its state, and opens one at a time", async () => {
    const { wrapper, router } = await mountAt()
    const tile = wrapper.find("#connector-lastfm")
    expect(tile.text()).toContain("Connected as royal")
    expect(tile.text()).toContain("Scrobbling off")
    expect(wrapper.find("#setting-lastfm").exists()).toBe(false)

    await tile.trigger("click")
    await flushPromises()
    expect(router.currentRoute.value.query.view).toBe("lastfm")
    expect(wrapper.find("#setting-lastfm").exists()).toBe(true)
    expect(wrapper.find("#connector-apple").exists()).toBe(false)

    await goBack(wrapper)
    await flushPromises()
    expect(wrapper.find("#connector-apple").exists()).toBe(true)
  })

  it("offers Jellyfin beside Navidrome, each with its own state", async () => {
    window.api.servers = { list: vi.fn(async () => [{ id: 1, type: "navidrome", username: "me", status: "ok" }]), onStatus: vi.fn() }
    const { wrapper } = await mountAt()
    expect(wrapper.find("#connector-jellyfin").text()).toContain("Jellyfin")
    expect(wrapper.find("#connector-jellyfin").text()).toContain("Not connected")
    expect(wrapper.find("#connector-navidrome").text()).toContain("Connected as me")
    delete window.api.servers
  })

  it("offers Navidrome, and shows the server name once connected", async () => {
    let { wrapper, router } = await mountAt()
    expect(wrapper.find("#connector-navidrome").text()).toContain("Not connected")
    await wrapper.find("#connector-navidrome").trigger("click")
    await flushPromises()
    expect(router.currentRoute.value.query.view).toBe("navidrome")
    expect(wrapper.find("#setting-navidrome").exists()).toBe(true)

    setActivePinia(createPinia())
    window.api.servers = { list: vi.fn(async () => [{ id: 1, type: "navidrome", name: "Home box", username: "me", status: "ok" }]), onStatus: vi.fn() }
    ;({ wrapper } = await mountAt())
    expect(wrapper.find("#connector-navidrome").text()).toContain("Connected as me")

    setActivePinia(createPinia())
    window.api.servers.list = vi.fn(async () => [{ id: 1, type: "navidrome", username: "me", status: "offline" }])
    ;({ wrapper } = await mountAt())
    expect(wrapper.find("#connector-navidrome").text()).toContain("Offline")
    delete window.api.servers
  })
})

describe("SettingsConnectors.vue YouTube Music", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    let signedIn = false
    window.api.youtube = {
      status: vi.fn(async () => ({ signedIn })),
      signIn: vi.fn(async () => ((signedIn = true), { ok: true })),
      signOut: vi.fn(async () => ((signedIn = false), { ok: true })),
    }
  })
  afterEach(() => delete window.api.youtube)

  const press = async (wrapper, label) => {
    await wrapper.findAll("button").find((b) => b.text() === label).trigger("click")
    await flushPromises()
  }

  it("has a tile with the YouTube logo that signs in and out", async () => {
    const { wrapper } = await mountAt()
    const tile = () => wrapper.find("#connector-youtube")
    expect(tile().text()).toContain("YouTube Music")
    expect(tile().text()).toContain("Guest, not signed in")
    expect(tile().find(".brand-mark").exists()).toBe(true)

    await tile().trigger("click")
    await flushPromises()
    await press(wrapper, "Sign in with Google")
    expect(window.api.youtube.signIn).toHaveBeenCalled()
    await goBack(wrapper)
    await flushPromises()
    expect(tile().text()).toContain("Signed in")

    await tile().trigger("click")
    await flushPromises()
    await press(wrapper, "Sign out")
    await goBack(wrapper)
    await flushPromises()
    expect(tile().text()).toContain("Guest, not signed in")
  })

  it("says why sign-in failed", async () => {
    window.api.youtube.signIn = vi.fn(async () => ({ ok: false, error: "no-browser" }))
    const { wrapper } = await mountAt("/settings?tab=connectors&view=youtube")
    await press(wrapper, "Sign in with Google")
    expect(wrapper.find('[role="alert"]').text()).toContain("Chrome, Edge, Brave, Chromium or Firefox")
  })
})
