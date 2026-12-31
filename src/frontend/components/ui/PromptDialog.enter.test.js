import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import PromptDialog from "./PromptDialog.vue"

describe("PromptDialog Enter key", () => {
  it("has the confirm button as the only submit button, so Enter confirms", () => {
    const wrapper = mount(PromptDialog, {
      props: { open: true, title: "New", label: "Name", confirmLabel: "Create", cancelLabel: "Cancel" },
      global: { stubs: { teleport: true } },
    })
    // Enter in a field presses the form's first submit button
    const submits = wrapper.findAll("button").filter((b) => b.element.type === "submit")
    expect(submits.map((b) => b.text())).toEqual(["Create"])
  })
})
