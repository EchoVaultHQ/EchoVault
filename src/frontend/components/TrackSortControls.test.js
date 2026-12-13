import { describe, it, expect } from "vitest"
import { mountWithPlugins } from "../test-helpers.js"
import TrackSortControls from "./TrackSortControls.vue"

function mountControls(props = {}) {
  return mountWithPlugins(TrackSortControls, {
    attachTo: document.body,
    props: { sortField: "name", sortDirection: "asc", ...props },
  })
}

const triggers = (w) => w.findAll(".sort-btn")

describe("TrackSortControls", () => {
  it("opens the order menu, lists every field and marks the current one checked", async () => {
    const w = mountControls()
    await triggers(w)[0].trigger("click")
    const items = w.findAll(".sort-menu [role='menuitemradio']")
    expect(items.map((i) => i.text())).toEqual(["Library order", "Name", "Artist", "Album", "Duration", "Format"])
    expect(items[1].attributes("aria-checked")).toBe("true")
    w.unmount()
  })

  it("picking an order emits update:sortField and closes the menu", async () => {
    const w = mountControls()
    await triggers(w)[0].trigger("click")
    await w.findAll(".sort-menu-item")[2].trigger("click")
    expect(w.emitted("update:sortField")[0]).toEqual(["artist"])
    expect(w.find(".sort-menu").exists()).toBe(false)
    w.unmount()
  })

  it("picking a direction emits update:sortDirection and closes the menu", async () => {
    const w = mountControls()
    await triggers(w)[1].trigger("click")
    const items = w.findAll(".sort-menu-item")
    expect(items.map((i) => i.text())).toEqual(["Ascending", "Descending"])
    await items[1].trigger("click")
    expect(w.emitted("update:sortDirection")[0]).toEqual(["desc"])
    expect(w.find(".sort-menu").exists()).toBe(false)
    w.unmount()
  })

  it("clicking the trigger again closes an open menu", async () => {
    const w = mountControls()
    await triggers(w)[0].trigger("click")
    expect(w.find(".sort-menu").exists()).toBe(true)
    await triggers(w)[0].trigger("click")
    expect(w.find(".sort-menu").exists()).toBe(false)
    w.unmount()
  })

  it("Escape inside the menu closes it and returns focus to the trigger", async () => {
    const w = mountControls()
    await triggers(w)[0].trigger("click")
    await w.find(".sort-menu").trigger("keydown", { key: "Escape" })
    expect(w.find(".sort-menu").exists()).toBe(false)
    expect(document.activeElement).toBe(triggers(w)[0].element)
    w.unmount()
  })

  it("opening one menu then clicking elsewhere closes it", async () => {
    const w = mountControls()
    await triggers(w)[0].trigger("click")
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    await w.vm.$nextTick()
    expect(w.find(".sort-menu").exists()).toBe(false)
    w.unmount()
  })

  it("the direction trigger is disabled while sorting by library order", () => {
    const w = mountControls({ sortField: "default" })
    expect(triggers(w)[1].attributes("disabled")).toBeDefined()
    w.unmount()
  })
})
