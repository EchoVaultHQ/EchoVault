import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import { chooseOption } from "../../test-helpers.js"
import EnhanceOutputBar from "./EnhanceOutputBar.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const mountBar = (props = {}) =>
  mount(EnhanceOutputBar, {
    props: { outputDir: "/music/out", playlists: [{ id: 3, name: "Fav" }], playlistId: null, concurrency: 1, ...props },
    global: { plugins: [i18n] },
  })

describe("EnhanceOutputBar", () => {
  it("shows the folder and emits choose-folder", async () => {
    const w = mountBar()
    expect(w.find(".path").text()).toBe("/music/out")
    expect(w.find(".path").attributes("title")).toBe("/music/out")
    await w.find('[data-action="choose-folder"]').trigger("click")
    expect(w.emitted("choose-folder")).toHaveLength(1)
  })

  it("emits update:playlistId from the playlist select, as number or null", async () => {
    const w = mountBar()
    const select = w.find('[data-field="playlist"]')
    await chooseOption(select, "Fav")
    expect(w.emitted("update:playlistId")[0]).toEqual([3])
    await w.setProps({ playlistId: 3 }) // the parent applies the first change
    await chooseOption(select, "None")
    expect(w.emitted("update:playlistId")[1]).toEqual([null])
  })

  it("states the output naming rule", () => {
    expect(mountBar().text()).toContain("_reconstructed.flac")
  })

  it("forwards create-playlist from the new-playlist field", async () => {
    const w = mountBar()
    await w.find('[data-action="new-playlist"]').trigger("click")
    await w.find("input").setValue("Road trip")
    await w.find("form").trigger("submit")
    expect(w.emitted("create-playlist")[0]).toEqual(["Road trip"])
  })

  it("emits update:concurrency for levels 1 to 4", async () => {
    const w = mountBar()
    const opts = w.findAll('[role="radiogroup"] [data-level]')
    expect(opts).toHaveLength(4)
    expect(opts[0].attributes("aria-checked")).toBe("true")
    await opts[3].trigger("click")
    expect(w.emitted("update:concurrency")[0]).toEqual([4])
    await opts[1].trigger("click")
    expect(w.emitted("update:concurrency")[1]).toEqual([2])
  })
})
