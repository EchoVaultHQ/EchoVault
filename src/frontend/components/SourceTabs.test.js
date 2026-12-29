import { describe, it, expect, vi, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import SourceTabs from "./SourceTabs.vue"

const page = { template: "<div/>" }

async function mountTabs(path) {
  const router = createTestRouter([
    { path: "/source/:id", component: page },
    { path: "/youtube", component: page },
    { path: "/apple", component: page },
    { path: "/settings", component: page },
  ])
  router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(SourceTabs, { router })
  await flushPromises()
  return { wrapper, router }
}

describe("SourceTabs.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    delete window.api.servers
  })

  it("has a tab for every source, then Connect, and marks the current one", async () => {
    const { wrapper } = await mountTabs("/youtube")
    const links = wrapper.findAll("a")
    expect(links.map((l) => l.attributes("href"))).toEqual(["#/source/local", "#/youtube", "#/apple", "#/settings?tab=connectors"])
    expect(wrapper.find("[aria-current=page]").text()).toContain("YouTube Music")
    expect(localStorage.getItem("sources:last")).toBe("/youtube")
  })

  it("shows servers, and says when one is offline", async () => {
    window.api.servers = { list: vi.fn(async () => [{ id: 3, type: "navidrome", name: "Away", status: "offline" }]), onStatus: vi.fn() }
    const { wrapper } = await mountTabs("/source/3")
    const current = wrapper.find("[aria-current=page]")
    expect(current.attributes("href")).toBe("#/source/3")
    expect(current.text()).toContain("Offline")
  })
})
