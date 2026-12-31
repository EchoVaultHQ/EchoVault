import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import EntityCard from "./ui/EntityCard.vue"
import Library from "./Library.vue"

const tr = (id, album, artist = "X", extra = {}) => ({
  id,
  title: `S${id}`,
  album,
  artist,
  file_path: `/m/${id}.flac`,
  cover: `/c/${album}.jpg`,
  ...extra,
})

async function mountLibrary(tracks, router = createTestRouter()) {
  window.api.getTracks.mockResolvedValue(tracks)
  const wrapper = mountWithPlugins(Library, { router })
  await flushPromises()
  return wrapper
}

const titles = (w) => w.findAllComponents(EntityCard).map((c) => c.props("title"))

describe("Library.vue grid", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("renders one EntityCard per album with the artist as subtitle", async () => {
    const w = await mountLibrary([tr(1, "A", "Joni"), tr(2, "A", "Joni"), tr(3, "B", "Nina"), tr(4, null)])
    expect(titles(w).sort()).toEqual(["A", "B"])
    expect(w.findAllComponents(EntityCard)[0].props("subtitle")).toBeTruthy()
  })

  it("opens an album at /library/album/<encoded name>", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountLibrary([tr(1, "100% Hits / #1")], router)
    w.findComponent(EntityCard).vm.$emit("open")
    expect(push).toHaveBeenCalledWith({ path: `/library/album/${encodeURIComponent("100% Hits / #1")}`, query: { by: "/m/" } })
  })

  it("sort select reorders the albums and persists the choice", async () => {
    localStorage.removeItem("libraryAlbumSort")
    const w = await mountLibrary([tr(1, "Zed", "Aaa"), tr(2, "Alpha", "Zzz")])
    expect(titles(w)).toEqual(["Alpha", "Zed"]) // recent: highest id first
    const select = w.findComponent({ name: "Select" })
    select.vm.$emit("update:modelValue", "artist")
    await flushPromises()
    expect(titles(w)).toEqual(["Zed", "Alpha"])
    expect(localStorage.getItem("libraryAlbumSort")).toBe("artist")
    select.vm.$emit("update:modelValue", "az")
    await flushPromises()
    expect(titles(w)).toEqual(["Alpha", "Zed"])
    localStorage.removeItem("libraryAlbumSort")
  })

  it("tags each album with its codec, or Mixed formats", async () => {
    const w = await mountLibrary([
      tr(1, "A"),
      tr(2, "B", "X", { file_path: "/m/2.flac" }),
      tr(3, "B", "X", { file_path: "/m/3.mp3" }),
    ])
    const tags = Object.fromEntries(w.findAllComponents(EntityCard).map((c) => [c.props("title"), c.props("tag")]))
    expect(tags.A).toBe("FLAC")
    expect(tags.B).not.toBe("FLAC")
    expect(tags.B).toBeTruthy()
  })

  it("does not flash the empty state before tracks load", async () => {
    let resolve
    window.api.getTracks.mockReturnValue(new Promise((r) => (resolve = r)))
    const w = mountWithPlugins(Library, { router: createTestRouter() })
    await flushPromises()
    expect(w.find(".empty-state").exists()).toBe(false)
    expect(w.find("[aria-busy='true']").exists()).toBe(true)
    resolve([])
    await flushPromises()
    expect(w.find(".empty-state").exists()).toBe(true)
  })

  it("shows a retry state when loading fails", async () => {
    window.api.getTracks.mockRejectedValueOnce(new Error("boom"))
    const w = mountWithPlugins(Library, { router: createTestRouter() })
    await flushPromises()
    expect(w.find(".empty-state").exists()).toBe(true)
    window.api.getTracks.mockResolvedValue([tr(1, "A")])
    await w.find(".empty-state button").trigger("click")
    await flushPromises()
    expect(titles(w)).toEqual(["A"])
  })

  it("shows the empty state with no tracks", async () => {
    const w = await mountLibrary([])
    expect(w.find(".empty-state").exists()).toBe(true)
    expect(w.findAllComponents(EntityCard)).toHaveLength(0)
  })

  it("is just the album grid: no nav pills or sidebar", async () => {
    const w = await mountLibrary([tr(1, "A")])
    expect(w.find(".pill-row").exists()).toBe(false)
    expect(w.find(".library-sidebar").exists()).toBe(false)
    expect(w.find(".album-view").exists()).toBe(false)
  })
})
