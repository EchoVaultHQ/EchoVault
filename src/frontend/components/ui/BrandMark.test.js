import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import BrandMark from "./BrandMark.vue"

describe("BrandMark", () => {
  it("shows a service's own logo, grey until it is on", () => {
    const off = mount(BrandMark, { props: { type: "navidrome", on: false } })
    expect(off.find("img").attributes("src")).toBeTruthy()
    expect(off.classes()).toContain("off")
    expect(mount(BrandMark, { props: { type: "navidrome" } }).classes()).not.toContain("off")
  })

  it("shows Jellyfin's logo", () => {
    expect(mount(BrandMark, { props: { type: "jellyfin" } }).find("img").attributes("src")).toBeTruthy()
  })

  it("draws the one-colour marks as paths", () => {
    expect(mount(BrandMark, { props: { type: "lastfm" } }).find("path").attributes("d")).toBeTruthy()
  })

  it("falls back to a plain server icon for a service with no logo yet", () => {
    const wrapper = mount(BrandMark, { props: { type: "somethingnew" } })
    expect(wrapper.find("img").exists()).toBe(false)
    expect(wrapper.find("svg").exists()).toBe(true)
  })
})
