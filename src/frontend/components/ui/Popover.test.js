import { describe, it, expect, afterEach, vi } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import Popover from "./Popover.vue"

function anchorAt(left, width = 60) {
  const el = document.createElement("button")
  el.getBoundingClientRect = () => ({ left, width, top: 600, bottom: 620, right: left + width })
  return el
}

function mountPopover({ anchor, panelWidth, viewport }) {
  window.innerWidth = viewport
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(panelWidth)
  return mount(Popover, { props: { open: true, anchor }, slots: { default: "<p>hi</p>" }, global: { stubs: { teleport: true } } })
}

afterEach(() => vi.restoreAllMocks())

describe("Popover", () => {
  it("stays inside the window when its anchor is near the right edge", async () => {
    const w = mountPopover({ anchor: anchorAt(500), panelWidth: 300, viewport: 545 })
    await flushPromises()
    const left = parseFloat(w.find(".popover").element.style.left)
    expect(left + 150).toBeLessThanOrEqual(545 - 8)
    expect(left - 150).toBeGreaterThanOrEqual(8)
  })

  it("centres the panel on the anchor when there is room", async () => {
    const w = mountPopover({ anchor: anchorAt(470), panelWidth: 200, viewport: 1200 })
    await flushPromises()
    expect(w.find(".popover").element.style.left).toBe("400px") // left edge = anchor centre (500) - half the panel (100)
  })

  it("moves back inside when the window is resized smaller", async () => {
    const w = mountPopover({ anchor: anchorAt(470), panelWidth: 200, viewport: 1200 })
    await flushPromises()
    window.innerWidth = 560
    window.dispatchEvent(new Event("resize"))
    await flushPromises()
    expect(parseFloat(w.find(".popover").element.style.left) + 100).toBeLessThanOrEqual(560 - 8)
    w.unmount()
  })

  it("stops listening for resizes once closed", async () => {
    const remove = vi.spyOn(window, "removeEventListener")
    const w = mountPopover({ anchor: anchorAt(100), panelWidth: 200, viewport: 1200 })
    await flushPromises()
    await w.setProps({ open: false })
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function))
  })
})

describe("Popover Escape", () => {
  it("marks the key as used so layers underneath stay open", async () => {
    const wrapper = mount(Popover, { props: { open: false, anchor: null }, attachTo: document.body })
    await wrapper.setProps({ open: true })
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true })
    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    wrapper.unmount()
  })
})
