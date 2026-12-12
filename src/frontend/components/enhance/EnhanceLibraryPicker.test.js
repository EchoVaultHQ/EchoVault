import { describe, it, expect, beforeEach, vi } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import { setActivePinia, createPinia } from "pinia"
import en from "../../../locales/en.json"
import EnhanceLibraryPicker from "./EnhanceLibraryPicker.vue"
import { useEnhanceQueueStore } from "../../store/enhanceQueue.js"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const tracks = [
  { id: 1, title: "Alpha", artist: "A", file_path: "/m/alpha.mp3" },
  { id: 2, title: "Beta", artist: "B", file_path: "/m/beta.flac" },
  { id: 3, title: "Gamma", artist: "C", file_path: "/m/gamma.mp3", isEnhanced: 1 },
  { id: 4, title: "Delta", artist: "D", file_path: "/m/delta.mp3" },
]

async function mountIt(query = "a") {
  const w = mount(EnhanceLibraryPicker, { global: { plugins: [i18n] } })
  await flushPromises()
  if (query) await w.find("input[type=text]").setValue(query)
  return w
}
const row = (w, id) => w.find(`[data-track="${id}"]`)

describe("EnhanceLibraryPicker", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getTracks.mockResolvedValue(tracks)
    window.api.enhanceQueueAdd.mockResolvedValue({ accepted: [], rejected: [] })
  })

  it("renders ineligible rows aria-disabled with a reason and cannot select them", async () => {
    const w = await mountIt()
    const flac = row(w, 2)
    expect(flac.exists()).toBe(true)
    expect(flac.attributes("aria-disabled")).toBe("true")
    expect(flac.text()).toContain("Already lossless")
    await flac.trigger("click")
    expect(flac.attributes("aria-checked")).toBe("false")
    expect(row(w, 3).attributes("aria-disabled")).toBe("true")
    expect(row(w, 1).attributes("aria-disabled")).toBeUndefined()
  })

  it("confirm adds only eligible selected ids", async () => {
    const w = await mountIt()
    await row(w, 1).trigger("click")
    await row(w, 2).trigger("click")
    await row(w, 4).trigger("click")
    const confirm = w.find('[data-action="confirm"]')
    expect(confirm.text()).toContain("Add 2 to queue")
    await confirm.trigger("click")
    await flushPromises()
    expect(window.api.enhanceQueueAdd).toHaveBeenCalledWith({ trackIds: [1, 4] })
    expect(w.emitted("close")).toBeTruthy()
  })

  it("shows an error state instead of the empty message when loading fails", async () => {
    window.api.getTracks.mockRejectedValue(new Error("db"))
    const w = await mountIt()
    expect(w.find('[data-testid="load-error"]').text()).toContain("Couldn't load your library")
    expect(w.text()).not.toContain("No tracks match")
  })

  it("shows a loading state while fetching", async () => {
    window.api.getTracks.mockReturnValue(new Promise(() => {}))
    const w = mount(EnhanceLibraryPicker, { global: { plugins: [i18n] } })
    await flushPromises()
    expect(w.find('[data-testid="loading"]').exists()).toBe(true)
  })

  it("confirm is disabled with nothing selected", async () => {
    const w = await mountIt("")
    expect(w.find('[data-action="confirm"]').attributes("disabled")).toBeDefined()
  })

  it("shows no tracks until something is typed, then only matches", async () => {
    const w = await mountIt("")
    expect(w.findAll("[data-track]")).toHaveLength(0)
    expect(w.find('[data-testid="search-hint"]').exists()).toBe(true)
    await w.find("input[type=text]").setValue("delta")
    expect(w.findAll("[data-track]")).toHaveLength(1)
    expect(w.find('[data-testid="search-hint"]').exists()).toBe(false)
  })

  it("caps the rendered rows and says there are more", async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ id: 100 + i, title: `Song ${i}`, artist: "X", file_path: `/m/${i}.mp3` }))
    window.api.getTracks.mockResolvedValue(many)
    const w = await mountIt("song")
    expect(w.findAll("[data-track]")).toHaveLength(50)
    expect(w.find('[data-testid="more"]').exists()).toBe(true)
  })

  it("matches artist and every word, and keeps selections across searches", async () => {
    const w = await mountIt("alpha")
    await row(w, 1).trigger("click")
    await w.find("input[type=text]").setValue("delta d")
    expect(row(w, 4).exists()).toBe(true)
    await row(w, 4).trigger("click")
    await w.find("input[type=text]").setValue("zzz")
    expect(w.text()).toContain("No tracks match")
    expect(w.find('[data-action="confirm"]').text()).toContain("Add 2 to queue")
    await w.find('[data-action="confirm"]').trigger("click")
    await flushPromises()
    expect(window.api.enhanceQueueAdd).toHaveBeenCalledWith({ trackIds: [1, 4] })
  })

  it("clear button empties the search and brings back the hint", async () => {
    const w = await mountIt("alpha")
    await w.find(".lib-clear").trigger("click")
    expect(w.find("input[type=text]").element.value).toBe("")
    expect(w.find('[data-testid="search-hint"]').exists()).toBe(true)
  })

  it("filters by search", async () => {
    const w = await mountIt("")
    await w.find("input[type=text]").setValue("delta")
    expect(row(w, 4).exists()).toBe(true)
    expect(row(w, 1).exists()).toBe(false)
  })

  it("all rows are disabled on unsupported platforms", async () => {
    useEnhanceQueueStore().engine.supported = false
    const w = await mountIt()
    expect(row(w, 1).attributes("aria-disabled")).toBe("true")
    expect(row(w, 1).text()).toContain("isn't available on this platform")
  })
})
