import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import EnhanceParallelPicker from "./EnhanceParallelPicker.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const mountIt = (modelValue = 2) =>
  mount(EnhanceParallelPicker, { props: { modelValue }, global: { plugins: [i18n] }, attachTo: document.body })

describe("EnhanceParallelPicker", () => {
  it("renders four radios and marks the current one", () => {
    const w = mountIt(2)
    const radios = w.findAll('[role="radio"]')
    expect(radios).toHaveLength(4)
    expect(radios.map((r) => r.attributes("aria-checked"))).toEqual(["false", "true", "false", "false"])
    expect(radios[1].findAll(".lane.lit")).toHaveLength(2)
  })

  it("emits the clicked level", async () => {
    const w = mountIt(1)
    await w.findAll('[role="radio"]')[3].trigger("click")
    expect(w.emitted("update:modelValue")[0]).toEqual([4])
  })

  it("moves with arrow keys and clamps at the ends", async () => {
    const w = mountIt(4)
    await w.find('[role="radiogroup"]').trigger("keydown", { key: "ArrowRight" })
    expect(w.emitted("update:modelValue")[0]).toEqual([4])
    await w.find('[role="radiogroup"]').trigger("keydown", { key: "ArrowLeft" })
    expect(w.emitted("update:modelValue")[1]).toEqual([3])
  })

  it("only the selected radio is tabbable", () => {
    const w = mountIt(3)
    expect(w.findAll('[role="radio"]').map((r) => r.attributes("tabindex"))).toEqual(["-1", "-1", "0", "-1"])
  })
})
