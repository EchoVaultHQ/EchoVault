import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { createTestRouter } from "../../test-helpers.js"
import SettingsConnectors from "./SettingsConnectors.vue"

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

    await wrapper.find(".back").trigger("click")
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
