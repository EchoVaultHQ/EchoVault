import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useLayoutStore } from "../store/layout.js"
import SideNav from "./SideNav.vue"

const page = { template: "<div/>" }

async function mountNav(path = "/") {
  const router = createTestRouter([
    { path: "/", component: page },
    { path: "/songs", component: page },
    { path: "/artists", component: page },
    { path: "/library", component: page },
    { path: "/library/album/:name", component: page },
    { path: "/media", component: page },
    { path: "/playlists", component: page },
    { path: "/playlists/:id", component: page },
  ])
  router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(SideNav, { router, attachTo: document.body })
  await flushPromises()
  return { wrapper, router }
}

async function openLibrary(wrapper) {
  await wrapper.find(".library-toggle").trigger("click")
  await flushPromises()
}

describe("SideNav.vue (spine)", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip", track_count: 3 }])
  })

  it("is an icon rail with an accessible name and tooltip on every link", async () => {
    const { wrapper } = await mountNav()
    const items = wrapper.findAll(".nav-item")
    expect(items.length).toBe(5)
    for (const item of items) {
      expect(item.attributes("aria-label")).toBeTruthy()
      expect(item.find(".tip").text()).toBe(item.attributes("aria-label"))
    }
  })

  it("marks only the matching link active", async () => {
    const { wrapper } = await mountNav("/songs")
    const active = wrapper.findAll(".nav-item.active")
    expect(active).toHaveLength(1)
    expect(active[0].attributes("href")).toBe("#/songs")
  })

  it("only Home is active at the root route", async () => {
    const { wrapper } = await mountNav("/")
    const active = wrapper.findAll(".nav-item.active")
    expect(active).toHaveLength(1)
    expect(active[0].attributes("href")).toBe("#/")
  })

  it("keeps Library active on album sub-routes", async () => {
    const { wrapper } = await mountNav("/library/album/Abbey")
    expect(wrapper.find(".nav-item.active").attributes("href")).toBe("#/library")
  })

  it("has a sliding active indicator", async () => {
    const { wrapper } = await mountNav("/songs")
    expect(wrapper.find(".active-indicator").exists()).toBe(true)
  })

  it("keeps the full accessible name for Media Management", async () => {
    const { wrapper } = await mountNav("/")
    const media = wrapper.findAll(".nav-item").find((a) => a.attributes("href") === "#/media")
    expect(media.attributes("aria-label")).toBe("Media Management")
  })
})

describe("SideNav library flyout", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip", track_count: 3 }])
  })

  it("is closed by default and the toggle opens and closes it", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
    expect(wrapper.find(".library-toggle").attributes("aria-expanded")).toBe("false")
    await openLibrary(wrapper)
    expect(wrapper.find(".library-flyout").exists()).toBe(true)
    expect(wrapper.find(".library-toggle").attributes("aria-expanded")).toBe("true")
    expect(useLayoutStore().libraryOpen).toBe(true)
    await openLibrary(wrapper)
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
  })

  it("lists Liked Songs and playlists, with chips that filter", async () => {
    const { wrapper } = await mountNav()
    await openLibrary(wrapper)
    expect(wrapper.findAll(".playlist-item").map((i) => i.find(".playlist-name").text())).toEqual([
      "Liked Songs",
      "Road Trip",
    ])
    const [all, playlists] = wrapper.findAll(".library-filters [role='button']")
    expect(all.attributes("aria-pressed")).toBe("true")
    await playlists.trigger("click")
    expect(playlists.attributes("aria-pressed")).toBe("true")
    expect(wrapper.findAll(".playlist-item").map((i) => i.find(".playlist-name").text())).toEqual(["Road Trip"])
  })

  it("closes on Escape", async () => {
    const { wrapper } = await mountNav()
    await openLibrary(wrapper)
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    await flushPromises()
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
  })

  it("closes when clicking outside, but not when clicking inside", async () => {
    const { wrapper } = await mountNav()
    await openLibrary(wrapper)
    await wrapper.find(".library-flyout").trigger("mousedown")
    expect(wrapper.find(".library-flyout").exists()).toBe(true)
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await flushPromises()
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
  })

  it("closes after navigating to a playlist", async () => {
    const { wrapper, router } = await mountNav()
    await openLibrary(wrapper)
    await wrapper.findAll(".playlist-item")[1].trigger("click")
    await flushPromises()
    expect(router.currentRoute.value.path).toBe("/playlists/1")
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
  })

  it("links to the full playlists page", async () => {
    const { wrapper } = await mountNav()
    await openLibrary(wrapper)
    expect(wrapper.find(".browse-all").attributes("href")).toBe("#/playlists")
  })
})

describe("SideNav playlist thumbnails", () => {
  it("falls back to the full cover when the thumbnail fails to load", async () => {
    document.body.innerHTML = ""
    setActivePinia(createPinia())
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "CHILL", cover: "/x/chill.jpg", track_count: 1 }])
    const { wrapper } = await mountNav()
    await openLibrary(wrapper)
    const img = wrapper.find(".playlist-thumb img")
    expect(img.attributes("src")).toMatch(/\?w=96$/)
    await img.trigger("error")
    expect(img.attributes("src")).not.toContain("?w=")
  })
})
