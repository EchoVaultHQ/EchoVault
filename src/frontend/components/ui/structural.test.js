import { describe, it, expect, vi } from "vitest"
import { mount } from "@vue/test-utils"
import Popover from "./Popover.vue"
import Tabs from "./Tabs.vue"
import EmptyState from "./EmptyState.vue"
import Meter from "./Meter.vue"

const stubTeleport = { global: { stubs: { teleport: true } } }

describe("Popover", () => {
  it("renders content only when open", async () => {
    const w = mount(Popover, { props: { open: false }, slots: { default: "hi" }, ...stubTeleport })
    expect(w.text()).toBe("")
    await w.setProps({ open: true })
    expect(w.text()).toBe("hi")
  })

  it("closes on Escape", async () => {
    const w = mount(Popover, { props: { open: true }, slots: { default: "x" }, ...stubTeleport })
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    expect(w.emitted("update:open")[0]).toEqual([false])
  })

  it("closes on outside mousedown but not inside", async () => {
    const w = mount(Popover, { props: { open: true }, slots: { default: "x" }, ...stubTeleport, attachTo: document.body })
    await w.find(".popover").trigger("mousedown")
    expect(w.emitted("update:open")).toBeUndefined()
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    expect(w.emitted("update:open")[0]).toEqual([false])
    w.unmount()
  })

  it("does not treat a mousedown on the anchor as outside", () => {
    const anchor = document.createElement("button")
    document.body.appendChild(anchor)
    const w = mount(Popover, { props: { open: true, anchor }, slots: { default: "x" }, ...stubTeleport })
    anchor.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    expect(w.emitted("update:open")).toBeUndefined()
    anchor.remove()
  })

  it("returns focus to the anchor when closed", async () => {
    const anchor = document.createElement("button")
    document.body.appendChild(anchor)
    const focus = vi.spyOn(anchor, "focus")
    const w = mount(Popover, { props: { open: true, anchor }, slots: { default: "x" }, ...stubTeleport })
    await w.setProps({ open: false })
    expect(focus).toHaveBeenCalled()
    anchor.remove()
  })
})

describe("Tabs", () => {
  const items = [
    { id: "now", label: "Now Playing" },
    { id: "queue", label: "Queue" },
    { id: "lyrics", label: "Lyrics" },
  ]

  it("marks the selected tab", () => {
    const w = mount(Tabs, { props: { modelValue: "queue", items } })
    const tabs = w.findAll('[role="tab"]')
    expect(tabs.map((t) => t.attributes("aria-selected"))).toEqual(["false", "true", "false"])
  })

  it("ArrowRight moves to the next tab and wraps", async () => {
    const w = mount(Tabs, { props: { modelValue: "lyrics", items } })
    await w.findAll('[role="tab"]')[2].trigger("keydown", { key: "ArrowRight" })
    expect(w.emitted("update:modelValue")[0]).toEqual(["now"])
  })

  it("ArrowLeft wraps backwards", async () => {
    const w = mount(Tabs, { props: { modelValue: "now", items } })
    await w.findAll('[role="tab"]')[0].trigger("keydown", { key: "ArrowLeft" })
    expect(w.emitted("update:modelValue")[0]).toEqual(["lyrics"])
  })

  it("clicking a tab selects it", async () => {
    const w = mount(Tabs, { props: { modelValue: "now", items } })
    await w.findAll('[role="tab"]')[1].trigger("click")
    expect(w.emitted("update:modelValue")[0]).toEqual(["queue"])
  })
})

describe("EmptyState", () => {
  it("renders title, description and slots", () => {
    const w = mount(EmptyState, {
      props: { title: "Nothing here", description: "Add a folder" },
      slots: { icon: "<i class='ic'/>", actions: "<button class='act'/>" },
    })
    expect(w.text()).toContain("Nothing here")
    expect(w.text()).toContain("Add a folder")
    expect(w.find(".ic").exists()).toBe(true)
    expect(w.find(".act").exists()).toBe(true)
  })
})

describe("Meter", () => {
  it("renders the requested number of bars", () => {
    expect(mount(Meter, { props: { active: true, bars: 7 } }).findAll(".bar")).toHaveLength(7)
    expect(mount(Meter, { props: { active: true } }).findAll(".bar")).toHaveLength(5)
  })

  it("is paused when inactive", () => {
    expect(mount(Meter, { props: { active: false } }).classes()).toContain("paused")
    expect(mount(Meter, { props: { active: true } }).classes()).not.toContain("paused")
  })
})
