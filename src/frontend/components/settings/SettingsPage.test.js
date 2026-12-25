import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { createMemoryHistory, createRouter } from "vue-router"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import SettingsPage from "./SettingsPage.vue"

async function mountAt(url) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/settings", component: SettingsPage }, { path: "/:p(.*)*", component: { template: "<div/>" } }],
  })
  router.push(url)
  await router.isReady()
  const wrapper = mountWithPlugins(SettingsPage, { router, attachTo: document.body })
  await flushPromises()
  return { wrapper, router }
}

const tabs = (w) => w.findAll('[role="tab"]')

describe("SettingsPage.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    window.api.lastfmGetStatus.mockResolvedValue({ hasCredentials: false, connected: false, username: null, scrobblingEnabled: false })
  })

  it("opens on General, the first tab", async () => {
    const { wrapper } = await mountAt("/settings")
    expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe("General")
    expect(wrapper.find('[role="tabpanel"]').text()).toContain("Display language")
    wrapper.unmount()
  })

  it("remembers the last tab and reopens on it", async () => {
    const first = await mountAt("/settings?tab=appearance")
    await first.wrapper.findAll('[role="tab"]').find((t) => t.text() === "Shortcuts").trigger("click")
    first.wrapper.unmount()
    const { wrapper } = await mountAt("/settings")
    expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe("Shortcuts")
    wrapper.unmount()
  })

  it("maps the old devices, profile and language tabs onto the merged ones", async () => {
    for (const [old, label] of [["audio", "Playback"], ["devices", "Playback"], ["profile", "General"], ["language", "General"]]) {
      const { wrapper } = await mountAt(`/settings?tab=${old}`)
      expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe(label)
      wrapper.unmount()
    }
  })

  it("falls back to General for an unknown tab instead of showing the raw id", async () => {
    const { wrapper } = await mountAt("/settings?tab=garbage")
    expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe("General")
    expect(wrapper.text()).not.toContain("garbage")
    wrapper.unmount()
  })

  it("uses the tabs pattern: one tab stop, linked panel, arrow keys move and select", async () => {
    const { wrapper, router } = await mountAt("/settings?tab=general")
    const all = tabs(wrapper)
    expect(all.filter((t) => t.attributes("tabindex") === "0")).toHaveLength(1)
    const panel = wrapper.find('[role="tabpanel"]')
    expect(panel.attributes("aria-labelledby")).toBe("settings-tab-general")
    expect(all[0].attributes("aria-controls")).toBe(panel.attributes("id"))

    await all[0].trigger("keydown", { key: "ArrowDown" })
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe("appearance")
    await tabs(wrapper)[1].trigger("keydown", { key: "End" })
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe("about")
    wrapper.unmount()
  })

  it("has no decorative shader", async () => {
    const { wrapper } = await mountAt("/settings")
    expect(wrapper.find("canvas").exists()).toBe(false)
    wrapper.unmount()
  })

  it("opens, scrolls to and flashes the card named by ?focus=, then drops it", async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { wrapper, router } = await mountAt("/settings?tab=appearance&focus=accent")
    await new Promise((r) => setTimeout(r, 50))
    await flushPromises()
    expect(document.getElementById("setting-accent").classList.contains("flash")).toBe(true)
    expect(scroll).toHaveBeenCalled()
    expect(router.currentRoute.value.query).toEqual({ tab: "appearance" })
    wrapper.unmount()
  })
})
