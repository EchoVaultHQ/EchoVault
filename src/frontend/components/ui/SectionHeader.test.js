import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import SectionHeader from "./SectionHeader.vue"

describe("SectionHeader", () => {
  it("renders a level-2 heading with the caller's class, and no actions box by default", () => {
    const w = mount(SectionHeader, { props: { title: "Albums", titleClass: "shelf-title" } })
    expect(w.get("h2.shelf-title").text()).toBe("Albums")
    expect(w.find(".section-header-actions").exists()).toBe(false)
  })

  it("renders actions", () => {
    const w = mount(SectionHeader, { props: { title: "Albums" }, slots: { actions: "<button class='a'>All</button>" } })
    expect(w.find(".section-header-actions .a").exists()).toBe(true)
  })
})
