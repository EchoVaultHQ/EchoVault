import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import EntityCard from "./EntityCard.vue"

const props = { cover: "echovault:///a.jpg", title: "Blue", subtitle: "Joni" }

describe("EntityCard", () => {
  it("renders title and subtitle", () => {
    const w = mount(EntityCard, { props })
    expect(w.text()).toContain("Blue")
    expect(w.text()).toContain("Joni")
  })

  it("emits open when the card is clicked", async () => {
    const w = mount(EntityCard, { props })
    await w.find(".entity-card").trigger("click")
    expect(w.emitted("open")).toHaveLength(1)
  })

  it("emits open on Enter for keyboard users", async () => {
    const w = mount(EntityCard, { props })
    await w.find(".entity-card").trigger("keydown", { key: "Enter" })
    expect(w.emitted("open")).toHaveLength(1)
  })

  it("play button emits play without opening", async () => {
    const w = mount(EntityCard, { props })
    await w.find(".entity-play").trigger("click")
    expect(w.emitted("play")).toHaveLength(1)
    expect(w.emitted("open")).toBeUndefined()
  })

  it("caps the stagger index at 12", () => {
    const w = mount(EntityCard, { props: { ...props, index: 40 } })
    expect(w.find(".entity-card").attributes("style")).toContain("--i: 12")
  })

  it("round adds the round class and requests a 256px thumbnail", () => {
    const w = mount(EntityCard, { props: { ...props, round: true } })
    expect(w.find(".entity-card").classes()).toContain("round")
    expect(w.find("img").attributes("src")).toBe("echovault:///a.jpg?w=256")
  })

  it("has no play button when playable is false", () => {
    const w = mount(EntityCard, { props: { ...props, playable: false } })
    expect(w.find(".entity-play").exists()).toBe(false)
  })
})
