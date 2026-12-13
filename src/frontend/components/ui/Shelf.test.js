import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import Shelf from "./Shelf.vue"

describe("Shelf", () => {
  it("renders the title and slotted items in the row", () => {
    const w = mount(Shelf, { props: { title: "Jump back in" }, slots: { default: "<i class='x'>1</i>" } })
    expect(w.find("h2").text()).toBe("Jump back in")
    expect(w.find(".shelf-row .x").exists()).toBe(true)
  })

  it("shows the action only when a label is given, and emits action", async () => {
    const without = mount(Shelf, { props: { title: "T" } })
    expect(without.find(".shelf-action").exists()).toBe(false)
    const w = mount(Shelf, { props: { title: "T", actionLabel: "See all" } })
    await w.find(".shelf-action").trigger("click")
    expect(w.emitted("action")).toHaveLength(1)
  })

  it("shows a play control only when a label is given, and emits play", async () => {
    expect(mount(Shelf, { props: { title: "T" } }).text()).not.toContain("Play")
    const w = mount(Shelf, { props: { title: "T", playLabel: "Play" } })
    await w.findAll(".shelf-action")[0].trigger("click")
    expect(w.emitted("play")).toHaveLength(1)
  })

  it("labels the region with its title", () => {
    const w = mount(Shelf, { props: { title: "Recently added" } })
    expect(w.find("section").attributes("aria-label")).toBe("Recently added")
  })
})
