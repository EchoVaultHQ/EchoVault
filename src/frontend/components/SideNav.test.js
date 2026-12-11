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
  const wrapper = mountWithPlugins(SideNav, { router })
  await flushPromises()
  return { wrapper, router }
}

describe("SideNav.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip", track_count: 3 }])
  })

  it("is expanded by default and shows link labels", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find(".side-nav").classes()).toContain("expanded")
    expect(wrapper.find(".nav-item span").text()).not.toBe("")
  })

  it("renders as a rail when the stored state is collapsed, with tooltips on every link", async () => {
    localStorage.setItem("sidebarExpanded", "0")
    const { wrapper } = await mountNav()
    expect(wrapper.find(".side-nav").classes()).toContain("rail")
    const items = wrapper.findAll(".nav-item")
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) expect(item.attributes("title")).toBeTruthy()
  })

  it("the collapse toggle flips the sidebar and the layout store", async () => {
    const { wrapper } = await mountNav()
    await wrapper.find(".collapse-toggle").trigger("click")
    expect(wrapper.find(".side-nav").classes()).toContain("rail")
    expect(useLayoutStore().sidebarExpanded).toBe(false)
    await wrapper.find(".collapse-toggle").trigger("click")
    expect(wrapper.find(".side-nav").classes()).toContain("expanded")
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

  it("shows playlists and filter chips in the library pane when expanded", async () => {
    const { wrapper } = await mountNav()
    const names = wrapper.findAll(".playlist-item").map((i) => i.text())
    expect(names).toEqual(expect.arrayContaining(["Road Trip"]))
    expect(wrapper.find(".library-filters").exists()).toBe(true)
  })

  it("hides the filter chips in rail mode but keeps playlist thumbnails", async () => {
    localStorage.setItem("sidebarExpanded", "0")
    const { wrapper } = await mountNav()
    expect(wrapper.find(".library-filters").exists()).toBe(false)
    expect(wrapper.find(".playlist-item").exists()).toBe(true)
  })

  it("filter chips toggle aria-pressed", async () => {
    const { wrapper } = await mountNav()
    const [all, playlists] = wrapper.findAll(".library-filters [role='button']")
    expect(all.attributes("aria-pressed")).toBe("true")
    await playlists.trigger("click")
    expect(playlists.attributes("aria-pressed")).toBe("true")
    // the Playlists filter drops the auto "Liked Songs" entry
    expect(wrapper.findAll(".playlist-item").map((i) => i.text())).toEqual(["Road Trip"])
    expect(all.attributes("aria-pressed")).toBe("false")
  })
})

describe("SideNav dock layout", () => {
  it("is two cards: navigation and library", async () => {
    const { wrapper } = await mountNav("/")
    expect(wrapper.find(".primary-nav").exists()).toBe(true)
    expect(wrapper.find(".library-pane").exists()).toBe(true)
    expect(wrapper.find(".primary-nav .library-pane").exists()).toBe(false)
  })

  it("the media item has a short rail label while keeping its full accessible name", async () => {
    const { wrapper } = await mountNav("/")
    const media = wrapper.findAll(".nav-item").find((a) => a.attributes("href") === "#/media" || a.attributes("href") === "/media")
    expect(media.attributes("aria-label")).toBe("Media Management")
    expect(media.find(".nav-label-short").text()).toBe("Media")
  })
})

describe("SideNav playlist thumbnails", () => {
  it("falls back to the full cover when the thumbnail fails to load", async () => {
    setActivePinia(createPinia())
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "CHILL", cover: "/x/chill.jpg", track_count: 1 }])
    const { wrapper } = await mountNav()
    const img = wrapper.find(".playlist-thumb img")
    expect(img.attributes("src")).toMatch(/\?w=96$/)
    await img.trigger("error")
    expect(img.attributes("src")).not.toContain("?w=")
  })
})
