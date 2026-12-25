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

  it("is an icon rail with an accessible name on every link", async () => {
    const { wrapper } = await mountNav()
    const items = wrapper.findAll(".nav-item")
    expect(items.length).toBe(7)
    for (const item of items) expect(item.attributes("aria-label")).toBeTruthy()
    expect(items.map((i) => i.attributes("aria-label")).slice(0, 5)).toEqual(["Home", "All Songs", "Albums", "Artists", "Apple Music"])
  })

  it("marks the current page with aria-current", async () => {
    const { wrapper } = await mountNav("/songs")
    const current = wrapper.findAll("[aria-current=page]")
    expect(current).toHaveLength(1)
    expect(current[0].attributes("href")).toBe("#/songs")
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

  it("keeps the full accessible name for Library folders", async () => {
    const { wrapper } = await mountNav("/")
    const media = wrapper.findAll(".nav-item").find((a) => a.attributes("href") === "#/media")
    expect(media.attributes("aria-label")).toBe("Library folders")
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
    await new Promise((r) => setTimeout(r, 450))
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

  it("opens a create dialog from the + tile", async () => {
    const { wrapper } = await mountNav()
    await wrapper.find(".lib-new[data-key=new]").trigger("click")
    await flushPromises()
    expect(document.body.querySelector("[role=dialog] input")).not.toBeNull()
  })

  it("opens a context menu on a playlist, without rename/delete on Liked", async () => {
    const { wrapper } = await mountNav()
    await wrapper.findAll(".lib-item")[1].trigger("contextmenu")
    await flushPromises()
    expect([...document.body.querySelectorAll("[role=menuitem]")].length).toBe(4)
    document.body.querySelector(".stack-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await flushPromises()
    expect(document.body.querySelector(".stack-menu")).toBeNull()
    await wrapper.findAll(".lib-item")[0].trigger("contextmenu")
    await flushPromises()
    expect(document.body.querySelectorAll(".stack-menu [role=menuitem]").length).toBe(2)
  })

  it("moves focus through the stack with the arrow keys (one tab stop)", async () => {
    const { wrapper } = await mountNav()
    const items = wrapper.findAll(".lib-item")
    expect(items[0].attributes("tabindex")).toBe("0")
    expect(items[1].attributes("tabindex")).toBe("-1")
    items[0].element.focus()
    await items[0].trigger("keydown", { key: "ArrowDown" })
    expect(document.activeElement).toBe(items[1].element)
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

describe("SideNav sources", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    setActivePinia(createPinia())
    window.api.getPlaylists.mockResolvedValue([])
  })
  const labels = (wrapper) => wrapper.findAll('[data-group="sources"] .nav-item').map((i) => i.attributes("aria-label"))

  it("shows none while there are only local files", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find('[data-group="sources"]').exists()).toBe(false)
  })

  it("shows one per source once a server is connected", async () => {
    window.api.servers = { list: vi.fn(async () => [{ id: 2, type: "navidrome", name: "Home box", status: "ok" }]), onStatus: vi.fn() }
    const { wrapper } = await mountNav()
    expect(labels(wrapper)).toEqual(["Local files", "Home box"])
    delete window.api.servers
  })
})

describe("SideNav service logos", () => {
  it("shows Apple Music's own logo on its rail link", async () => {
    setActivePinia(createPinia())
    window.api.getPlaylists.mockResolvedValue([])
    const { wrapper } = await mountNav()
    expect(wrapper.find('[aria-label="Apple Music"] .brand-mark').exists()).toBe(true)
  })
})

describe("SideNav playlist covers", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    setActivePinia(createPinia())
  })

  it("draws one thing per playlist: its cover, or the placeholder, plus the server logo", async () => {
    window.api.getPlaylists.mockResolvedValue([
      { id: 1, name: "With cover", cover: "/c/a.jpg", track_count: 1 },
      { id: 2, name: "Bare", track_count: 0 },
      { id: 3, name: "On server", cover: "/c/b.jpg", server_id: 2, track_count: 1 },
    ])
    const { wrapper } = await mountNav()
    const items = wrapper.findAll(".lib-item").slice(1)
    expect(items.map((i) => i.find(".lib-cover-default").exists())).toEqual([false, true, false])
    expect(items.map((i) => i.find(".lib-server").exists())).toEqual([false, false, true])
  })
})
