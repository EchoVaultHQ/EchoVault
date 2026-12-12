import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import Cover from "./Cover.vue"
import Skeleton from "./Skeleton.vue"

describe("Cover", () => {
  it("shows the fallback image when there is no src", () => {
    const w = mount(Cover)
    expect(w.find("img").attributes("src")).toContain("default-cover")
    expect(w.find(".cover-skeleton").exists()).toBe(false)
  })

  it("swaps to the fallback when the image fails to load", async () => {
    const w = mount(Cover, { props: { src: "echovault:///missing.jpg" } })
    expect(w.find("img").attributes("src")).toBe("echovault:///missing.jpg")
    await w.find("img").trigger("error")
    expect(w.find("img").attributes("src")).toContain("default-cover")
  })

  it("shows a skeleton until the image loads", async () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg" } })
    expect(w.find(".cover-skeleton").exists()).toBe(true)
    await w.find("img").trigger("load")
    expect(w.find(".cover-skeleton").exists()).toBe(false)
  })

  it("resets state when src changes", async () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg" } })
    await w.find("img").trigger("error")
    await w.setProps({ src: "echovault:///b.jpg" })
    expect(w.find("img").attributes("src")).toBe("echovault:///b.jpg")
  })

  it("sets a view-transition-name from sharedName", () => {
    const w = mount(Cover, { props: { sharedName: "cover-7" } })
    expect(w.attributes("style")).toContain("view-transition-name: cover-7")
  })

  it("loads lazily and decodes async", () => {
    const img = mount(Cover, { props: { src: "x.jpg" } }).find("img")
    expect(img.attributes("decoding")).toBe("async")
    expect(img.attributes("loading")).toBe("lazy")
  })

  it("applies a numeric size as px", () => {
    const w = mount(Cover, { props: { size: 64 } })
    expect(w.attributes("style")).toContain("width: 64px")
  })
})

describe("Skeleton", () => {
  it("applies width and height", () => {
    const w = mount(Skeleton, { props: { width: "120px", height: "12px" } })
    expect(w.attributes("style")).toContain("width: 120px")
    expect(w.attributes("style")).toContain("height: 12px")
    expect(w.attributes("aria-hidden")).toBe("true")
  })
})

describe("Cover thumbnails", () => {
  it("requests a thumbnail when thumbWidth is set", () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg", thumbWidth: 96 } })
    expect(w.find("img").attributes("src")).toBe("echovault:///a.jpg?w=96")
  })

  it("falls back to the full image, then the default cover, on errors", async () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg", thumbWidth: 96 } })
    await w.find("img").trigger("error")
    expect(w.find("img").attributes("src")).toBe("echovault:///a.jpg")
    await w.find("img").trigger("error")
    expect(w.find("img").attributes("src")).toContain("default-cover")
  })

  it("leaves src unchanged without thumbWidth", () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg" } })
    expect(w.find("img").attributes("src")).toBe("echovault:///a.jpg")
  })

  it("restarts the ladder when src changes", async () => {
    const w = mount(Cover, { props: { src: "echovault:///a.jpg", thumbWidth: 96 } })
    await w.find("img").trigger("error")
    await w.setProps({ src: "echovault:///b.jpg" })
    expect(w.find("img").attributes("src")).toBe("echovault:///b.jpg?w=96")
  })
})
