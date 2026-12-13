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

  it("opens on Audio, the listener's most-used tab", async () => {
    const { wrapper } = await mountAt("/settings")
    expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe("Audio")
    expect(wrapper.find('[role="tabpanel"]').text()).toContain("Signal path")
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
    for (const [old, label] of [["devices", "Audio"], ["profile", "General"], ["language", "General"]]) {
      const { wrapper } = await mountAt(`/settings?tab=${old}`)
      expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe(label)
      wrapper.unmount()
    }
  })

  it("falls back to Audio for an unknown tab instead of showing the raw id", async () => {
    const { wrapper } = await mountAt("/settings?tab=garbage")
    expect(tabs(wrapper).find((t) => t.attributes("aria-selected") === "true").text()).toBe("Audio")
    expect(wrapper.text()).not.toContain("garbage")
    wrapper.unmount()
  })

  it("uses the tabs pattern: one tab stop, linked panel, arrow keys move and select", async () => {
    const { wrapper, router } = await mountAt("/settings?tab=audio")
    const all = tabs(wrapper)
    expect(all.filter((t) => t.attributes("tabindex") === "0")).toHaveLength(1)
    const panel = wrapper.find('[role="tabpanel"]')
    expect(panel.attributes("aria-labelledby")).toBe("settings-tab-audio")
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

  describe("search", () => {
    it("finds a setting by name and jumps to its tab and card", async () => {
      const { wrapper, router } = await mountAt("/settings?tab=audio")
      const scroll = vi.fn()
      Element.prototype.scrollIntoView = scroll
      await wrapper.find(".search-input").setValue("accent")
      expect(wrapper.find(".results-count").text()).toMatch(/result/)
      await wrapper.find(".result").trigger("click")
      await flushPromises()
      await new Promise((r) => setTimeout(r, 50))
      expect(router.currentRoute.value.query.tab).toBe("appearance")
      expect(document.getElementById("setting-accent")).not.toBeNull()
      expect(scroll).toHaveBeenCalled()
      expect(wrapper.find(".search-input").element.value).toBe("")
      wrapper.unmount()
    })

    it("jumps within the current tab without switching", async () => {
      const { wrapper, router } = await mountAt("/settings?tab=audio")
      Element.prototype.scrollIntoView = vi.fn()
      await wrapper.find(".search-input").setValue("equalizer")
      await wrapper.find(".result").trigger("click")
      await flushPromises()
      expect(router.currentRoute.value.query.tab).toBe("audio")
      expect(document.getElementById("setting-equalizer").classList.contains("flash")).toBe(true)
      wrapper.unmount()
    })

    it("says so when nothing matches, and clears with Escape", async () => {
      const { wrapper } = await mountAt("/settings")
      await wrapper.find(".search-input").setValue("zzzz")
      expect(wrapper.find(".results-count").text()).toContain("No settings match")
      await wrapper.find(".search-input").trigger("keydown", { key: "Escape" })
      expect(wrapper.find(".results").exists()).toBe(false)
      wrapper.unmount()
    })
  })
})
