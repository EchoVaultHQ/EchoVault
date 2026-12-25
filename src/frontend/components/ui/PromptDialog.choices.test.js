import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import PromptDialog from "./PromptDialog.vue"

const base = { open: true, title: "New", label: "Name", confirmLabel: "Ok", cancelLabel: "No" }
const global = { stubs: { teleport: true } }

describe("PromptDialog choices", () => {
  it("offers where to save, starting on the first, and reports the pick", async () => {
    const choices = [{ value: 2, label: "Home box" }, { value: 0, label: "This computer" }]
    const wrapper = mount(PromptDialog, { props: { ...base, choices, choiceLabel: "Save on" }, global })
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios.map((r) => r.element.checked)).toEqual([true, false])
    await radios[1].setValue()
    await wrapper.find('input[type="text"]').setValue("Mix")
    await wrapper.find("form").trigger("submit")
    expect(wrapper.emitted("confirm")[0]).toEqual(["Mix", 0])
  })

  it("is unchanged without choices", async () => {
    const wrapper = mount(PromptDialog, { props: base, global })
    expect(wrapper.find('input[type="radio"]').exists()).toBe(false)
    await wrapper.find("input").setValue("Mix")
    await wrapper.find("form").trigger("submit")
    expect(wrapper.emitted("confirm")[0]).toEqual(["Mix"])
  })
})
