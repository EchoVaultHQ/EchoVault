import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import OptionList from "./OptionList.vue"

const options = [
  { value: "a", label: "Alpha", hint: "first" },
  { value: "b", label: "Beta", badge: "New" },
  { value: "c", label: "Gamma", disabled: true },
  { value: "d", label: "Delta" },
]

function make(modelValue = "a", extra = {}) {
  return mount(OptionList, { props: { modelValue, options, ariaLabel: "Letters", ...extra }, attachTo: document.body })
}

describe("OptionList", () => {
  it("is a radiogroup with the checked option marked", () => {
    const w = make("b")
    expect(w.find('[role="radiogroup"]').attributes("aria-label")).toBe("Letters")
    const radios = w.findAll('[role="radio"]')
    expect(radios.map((r) => r.attributes("aria-checked"))).toEqual(["false", "true", "false", "false"])
    expect(radios[1].text()).toContain("New")
    expect(radios[0].text()).toContain("first")
    w.unmount()
  })

  it("makes only the checked option a Tab stop", () => {
    const w = make("b")
    expect(w.findAll('[role="radio"]').map((r) => r.attributes("tabindex"))).toEqual(["-1", "0", "-1", "-1"])
    w.unmount()
  })

  it("emits the clicked value", async () => {
    const w = make()
    await w.findAll('[role="radio"]')[1].trigger("click")
    expect(w.emitted("update:modelValue")[0]).toEqual(["b"])
    w.unmount()
  })

  it("moves with the arrow keys, skipping disabled options and wrapping", async () => {
    const w = make("b")
    await w.findAll('[role="radio"]')[1].trigger("focus")
    document.activeElement?.blur?.()
    w.findAll('[role="radio"]')[1].element.focus()
    await w.find('[role="radiogroup"]').trigger("keydown", { key: "ArrowDown" })
    expect(w.emitted("update:modelValue").at(-1)).toEqual(["d"]) // c is disabled
    w.findAll('[role="radio"]')[3].element.focus()
    await w.find('[role="radiogroup"]').trigger("keydown", { key: "ArrowDown" })
    expect(w.emitted("update:modelValue").at(-1)).toEqual(["a"])
    await w.find('[role="radiogroup"]').trigger("keydown", { key: "End" })
    expect(w.emitted("update:modelValue").at(-1)).toEqual(["d"])
    w.unmount()
  })

  it("disables every option when the list is disabled", () => {
    const w = make("a", { disabled: true })
    expect(w.findAll('[role="radio"]').every((r) => r.attributes("disabled") !== undefined)).toBe(true)
    w.unmount()
  })
})
