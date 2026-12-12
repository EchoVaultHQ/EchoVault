import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import EnhancePlaylistStrip from "./EnhancePlaylistStrip.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const playlists = [
  { id: 3, name: "Fav", coverUrl: null },
  { id: 5, name: "Focus", coverUrl: null },
]
const mountIt = (modelValue = null) =>
  mount(EnhancePlaylistStrip, { props: { playlists, modelValue }, global: { plugins: [i18n] } })

describe("EnhancePlaylistStrip", () => {
  it("lists None plus every playlist and marks the selection", () => {
    const w = mountIt(5)
    const radios = w.findAll('[role="radio"]')
    expect(radios).toHaveLength(3)
    expect(radios[0].attributes("aria-checked")).toBe("false")
    expect(w.find('[data-playlist="5"]').attributes("aria-checked")).toBe("true")
  })

  it("selects None by default", () => {
    const w = mountIt(null)
    expect(w.find('[data-playlist="none"]').attributes("aria-checked")).toBe("true")
  })

  it("emits the playlist id, or null for None", async () => {
    const w = mountIt(null)
    await w.find('[data-playlist="3"]').trigger("click")
    expect(w.emitted("update:modelValue")[0]).toEqual([3])
    await w.find('[data-playlist="none"]').trigger("click")
    expect(w.emitted("update:modelValue")[1]).toEqual([null])
  })

  it("creates a playlist by name and ignores an empty name", async () => {
    const w = mountIt(null)
    await w.find('[data-action="new-playlist"]').trigger("click")
    const input = w.find("input")
    await input.setValue("   ")
    await w.find("form").trigger("submit")
    expect(w.emitted("create")).toBeUndefined()
    await input.setValue("  Road trip ")
    await w.find("form").trigger("submit")
    expect(w.emitted("create")[0]).toEqual(["Road trip"])
  })
})
