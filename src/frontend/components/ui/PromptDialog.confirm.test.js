import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import PromptDialog from "./PromptDialog.vue"

describe("PromptDialog with no text field", () => {
  it("lets a delete be confirmed", async () => {
    const wrapper = mount(PromptDialog, {
      props: { open: true, title: "Delete?", confirmLabel: "Delete", cancelLabel: "Cancel", danger: true },
      global: { stubs: { teleport: true } },
    })
    const confirm = wrapper.find('button[type="submit"]')
    expect(confirm.attributes("disabled")).toBeUndefined()
  })
})
