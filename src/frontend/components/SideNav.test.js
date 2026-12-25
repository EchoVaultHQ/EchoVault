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
    expect(items.length).toBe(7) // four places, Enhance, Sources, Playlists
    for (const item of items) expect(item.attributes("aria-label")).toBeTruthy()
    expect(items.map((i) => i.attributes("aria-label")).slice(0, 4)).toEqual(["Home", "All Songs", "Albums", "Artists"])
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
})

const openPanel = async (wrapper, name) => {
  await wrapper.find(`[data-panel="${name}"]`).trigger("click")
  await flushPromises()
}
const reset = () => {
  document.body.innerHTML = ""
  localStorage.clear()
  setActivePinia(createPinia())
  vi.clearAllMocks()
  delete window.api.servers
}

describe("SideNav playlists panel", () => {
  beforeEach(() => {
    reset()
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip", track_count: 3 }])
  })
  const open = async (path) => {
    const mounted = await mountNav(path)
    await openPanel(mounted.wrapper, "playlists")
    return mounted
  }

  it("keeps covers off the rail until it is opened", async () => {
    const { wrapper } = await mountNav()
    expect(wrapper.find(".lib-item").exists()).toBe(false)
    expect(wrapper.find('[data-panel="playlists"]').attributes("aria-expanded")).toBe("false")
  })

  it("lists Liked Songs then each playlist, with names and counts", async () => {
    const { wrapper } = await open()
    const items = wrapper.findAll(".lib-item")
    expect(items.map((i) => i.attributes("href"))).toEqual(["#/playlists/liked", "#/playlists/1"])
    expect(items[1].text()).toContain("Road Trip")
    expect(items[1].text()).toContain("3 tracks")
    expect(wrapper.find('.rail-panel a[href="#/playlists"]').exists()).toBe(true)
  })

  it("narrows the list as you type", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip" }, { id: 2, name: "Focus" }])
    const { wrapper } = await open()
    await wrapper.find('.rail-panel input').setValue("foc")
    expect(wrapper.findAll(".lib-item").map((i) => i.attributes("href"))).toEqual(["#/playlists/2"])
  })

  it("closes on Escape, on a click outside, and after going somewhere", async () => {
    const { wrapper, router } = await open()
    await wrapper.find(".rail-panel").trigger("keydown", { key: "Escape" })
    expect(wrapper.find(".rail-panel").exists()).toBe(false)
    await openPanel(wrapper, "playlists")
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await flushPromises()
    expect(wrapper.find(".rail-panel").exists()).toBe(false)
    await openPanel(wrapper, "playlists")
    await router.push("/playlists/1")
    await flushPromises()
    expect(wrapper.find(".rail-panel").exists()).toBe(false)
  })

  it("creates a playlist from the panel", async () => {
    const { wrapper } = await open()
    await wrapper.find(".lib-new[data-key=new]").trigger("click")
    await flushPromises()
    expect(document.body.querySelector("[role=dialog] input")).not.toBeNull()
  })

  it("opens a context menu on a playlist, without rename/delete on Liked", async () => {
    const { wrapper } = await open()
    await wrapper.findAll(".lib-item")[1].trigger("contextmenu")
    await flushPromises()
    expect(document.body.querySelectorAll(".stack-menu [role=menuitem]").length).toBe(4)
    document.body.querySelector(".stack-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await flushPromises()
    await wrapper.findAll(".lib-item")[0].trigger("contextmenu")
    await flushPromises()
    expect(document.body.querySelectorAll(".stack-menu [role=menuitem]").length).toBe(2)
  })

  it("moves focus through the list with the arrow keys (one tab stop)", async () => {
    const { wrapper } = await open()
    const items = wrapper.findAll(".lib-item")
    expect(items[0].attributes("tabindex")).toBe("0")
    expect(items[1].attributes("tabindex")).toBe("-1")
    items[0].element.focus()
    await items[0].trigger("keydown", { key: "ArrowDown" })
    expect(document.activeElement).toBe(items[1].element)
  })

  it("draws one thing per playlist: its cover, or the placeholder, plus the server logo", async () => {
    window.api.getPlaylists.mockResolvedValue([
      { id: 1, name: "With cover", cover: "/c/a.jpg", track_count: 1 },
      { id: 2, name: "Bare", track_count: 0 },
      { id: 3, name: "On server", cover: "/c/b.jpg", server_id: 2, track_count: 1 },
    ])
    const { wrapper } = await open()
    const items = wrapper.findAll(".lib-item").slice(1)
    expect(items.map((i) => i.find(".lib-cover-default").exists())).toEqual([false, true, false])
    expect(items.map((i) => i.find(".lib-server").exists())).toEqual([false, false, true])
  })

  it("falls back to the full cover when the thumbnail fails to load", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "CHILL", cover: "/x/chill.jpg", track_count: 1 }])
    const { wrapper } = await open()
    const img = wrapper.find(".lib-cover img")
    expect(img.attributes("src")).toMatch(/\?w=96$/)
    await img.trigger("error")
    expect(img.attributes("src")).not.toContain("?w=")
  })
})

describe("SideNav sources panel", () => {
  beforeEach(() => {
    reset()
    window.api.getPlaylists.mockResolvedValue([])
  })

  it("lists local files and Apple Music even with nothing connected", async () => {
    const { wrapper } = await mountNav()
    await openPanel(wrapper, "sources")
    const rows = wrapper.findAll(".source-row")
    expect(rows.map((r) => r.attributes("href"))).toEqual(["#/source/local", "#/youtube", "#/apple"])
    expect(rows[1].find(".brand-mark").exists()).toBe(true)
    expect(rows[2].find(".brand-mark").exists()).toBe(true)
    expect(wrapper.find('.rail-panel a[href="#/media"]').attributes("aria-label")).toBe("Library folders")
    expect(wrapper.find(".rail-panel").text()).toContain("Connect a source")
  })

  it("shows each server with its song count and state", async () => {
    window.api.servers = { list: vi.fn(async () => [{ id: 2, type: "navidrome", name: "Home box", status: "ok", songCount: 388 }, { id: 3, type: "navidrome", name: "Away", status: "offline", songCount: 1 }]), onStatus: vi.fn() }
    const { wrapper } = await mountNav()
    await openPanel(wrapper, "sources")
    const rows = wrapper.findAll(".source-row")
    expect(rows.map((r) => r.attributes("href"))).toEqual(["#/source/local", "#/source/2", "#/source/3", "#/youtube", "#/apple"])
    expect(rows[1].text()).toContain("388 songs")
    expect(rows[2].text()).toContain("Offline")
  })
})
