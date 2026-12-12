import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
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

describe("SideNav library cover stack", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip", track_count: 3 }])
  })

  it("has no library flyout or toggle any more", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find(".library-flyout").exists()).toBe(false)
    expect(wrapper.find(".library-toggle").exists()).toBe(false)
  })

  it("stacks Liked Songs then each playlist as links", async () => {
    const { wrapper } = await mountNav()
    const items = wrapper.findAll(".library-stack .lib-item")
    expect(items.map((i) => i.attributes("aria-label"))).toEqual(["Liked Songs", "Road Trip"])
    expect(items.map((i) => i.attributes("href"))).toEqual(["#/playlists/liked", "#/playlists/1"])
  })

  it("shows a tooltip with name and track count on hover, and hides it on leave", async () => {
    const { wrapper } = await mountNav()
    const road = wrapper.findAll(".lib-item")[1]
    await road.trigger("mouseenter")
    await flushPromises()
    expect(wrapper.find(".lib-tip-name").text()).toBe("Road Trip")
    expect(wrapper.find(".lib-tip-meta").text()).toBe("3 tracks")
    await road.trigger("mouseleave")
    await flushPromises()
    expect(wrapper.find(".lib-tip").exists()).toBe(false)
  })

  it("rings the playlist that is currently open", async () => {
    const { wrapper } = await mountNav("/playlists/1")
    const items = wrapper.findAll(".lib-item")
    expect(items[1].classes()).toContain("router-link-active")
    expect(items[0].classes()).not.toContain("router-link-active")
  })

  it("links to the full playlists page", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find(".lib-all").attributes("href")).toBe("#/playlists")
  })
})

describe("SideNav playlist thumbnails", () => {
  it("falls back to the full cover when the thumbnail fails to load", async () => {
    document.body.innerHTML = ""
    setActivePinia(createPinia())
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "CHILL", cover: "/x/chill.jpg", track_count: 1 }])
    const { wrapper } = await mountNav()
    const img = wrapper.find(".lib-cover img")
    expect(img.attributes("src")).toMatch(/\?w=96$/)
    await img.trigger("error")
    expect(img.attributes("src")).not.toContain("?w=")
  })
})
