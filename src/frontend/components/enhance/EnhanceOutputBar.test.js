import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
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

  it("emits update:playlistId as number or null", async () => {
    const w = mountBar()
    const sel = w.find("select")
    expect(sel.findAll("option")[0].text()).toBe("Enhanced only")
    await sel.setValue("3")
    expect(w.emitted("update:playlistId")[0]).toEqual([3])
    await sel.setValue("")
    expect(w.emitted("update:playlistId")[1]).toEqual([null])
  })

  it("emits update:concurrency with 1 or 2", async () => {
    const w = mountBar()
    const opts = w.findAll('[role="radio"]')
    expect(opts[0].attributes("aria-checked")).toBe("true")
    await opts[1].trigger("click")
    expect(w.emitted("update:concurrency")[0]).toEqual([2])
    await opts[0].trigger("click")
    expect(w.emitted("update:concurrency")[1]).toEqual([1])
  })
})
