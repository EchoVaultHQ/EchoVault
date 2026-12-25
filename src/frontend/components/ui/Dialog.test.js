import { describe, it, expect, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import Dialog from "./Dialog.vue"

const make = (opts = {}) =>
  mount(Dialog, {
    attachTo: document.body,
    props: { title: "Remove?" },
    slots: { default: "<input class='a'>", actions: "<button class='b'>OK</button>" },
    ...opts,
  })

describe("Dialog", () => {
  let w
  afterEach(() => {
    w?.unmount()
    document.body.innerHTML = ""
  })

  it("is a modal dialog named by its title", () => {
    w = make()
    const d = w.get('[role="dialog"]')
    expect(d.attributes("aria-modal")).toBe("true")
    expect(document.getElementById(d.attributes("aria-labelledby")).textContent).toBe("Remove?")
  })

  it("closes on Escape and on the backdrop, not on the panel", async () => {
    w = make()
    await w.get('[role="dialog"]').trigger("mousedown")
    expect(w.emitted("close")).toBeUndefined()
    await w.get('[role="dialog"]').trigger("keydown", { key: "Escape" })
    await w.get(".dialog-overlay").trigger("mousedown")
    expect(w.emitted("close")).toHaveLength(2)
  })

  it("keeps Tab inside", async () => {
    w = make()
    w.get(".b").element.focus()
    await w.get(".b").trigger("keydown", { key: "Tab" })
    expect(document.activeElement).toBe(w.get(".a").element)
    await w.get(".a").trigger("keydown", { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(w.get(".b").element)
  })

  it("gives focus back to whatever had it", () => {
    const opener = document.body.appendChild(document.createElement("button"))
    opener.focus()
    w = make()
    w.get(".a").element.focus()
    w.unmount()
    w = null
    expect(document.activeElement).toBe(opener)
  })
})
