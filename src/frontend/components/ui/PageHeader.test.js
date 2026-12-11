import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import PageHeader from "./PageHeader.vue"

describe("PageHeader", () => {
  it("renders the title as the page h1", () => {
    const w = mount(PageHeader, { props: { title: "Artists" } })
    expect(w.find("h1.page-title").text()).toBe("Artists")
  })

  it("shows the meta line only when given", () => {
    expect(mount(PageHeader, { props: { title: "T" } }).find(".page-meta").exists()).toBe(false)
    const w = mount(PageHeader, { props: { title: "T", meta: "12 songs" } })
    expect(w.find(".page-meta").text()).toBe("12 songs")
  })

  it("renders the actions slot", () => {
    const w = mount(PageHeader, { props: { title: "T" }, slots: { actions: "<button class='a'>go</button>" } })
    expect(w.find(".page-actions .a").exists()).toBe(true)
  })
})
