import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import BaseButton from "./BaseButton.vue"
import IconButton from "./IconButton.vue"
import Chip from "./Chip.vue"

describe("BaseButton", () => {
  it("applies the variant class", () => {
    const w = mount(BaseButton, { props: { variant: "primary" }, slots: { default: "Go" } })
    expect(w.classes()).toContain("variant-primary")
    expect(w.text()).toBe("Go")
  })

  it("defaults to the secondary variant", () => {
    expect(mount(BaseButton).classes()).toContain("variant-secondary")
  })

  it("emits click when enabled", async () => {
    const w = mount(BaseButton)
    await w.trigger("click")
    expect(w.emitted("click")).toHaveLength(1)
  })

  it("does not emit click when disabled or loading", async () => {
    const d = mount(BaseButton, { props: { disabled: true } })
    await d.trigger("click")
    expect(d.emitted("click")).toBeUndefined()
    const l = mount(BaseButton, { props: { loading: true } })
    await l.trigger("click")
    expect(l.emitted("click")).toBeUndefined()
    expect(l.attributes("aria-busy")).toBe("true")
  })
})

describe("IconButton", () => {
  it("exposes its label as aria-label and title", () => {
    const w = mount(IconButton, { props: { label: "Play" } })
    expect(w.attributes("aria-label")).toBe("Play")
    expect(w.attributes("title")).toBe("Play")
  })

  it("reflects active state with aria-pressed", () => {
    const w = mount(IconButton, { props: { label: "Shuffle", active: true } })
    expect(w.attributes("aria-pressed")).toBe("true")
    expect(w.classes()).toContain("active")
  })

  it("defaults to the md control size and accepts another", () => {
    expect(mount(IconButton, { props: { label: "x" } }).classes()).toContain("size-md")
    expect(mount(IconButton, { props: { label: "x", size: "lg" } }).classes()).toContain("size-lg")
  })

  it("emits click", async () => {
    const w = mount(IconButton, { props: { label: "x" } })
    await w.trigger("click")
    expect(w.emitted("click")).toHaveLength(1)
  })
})

describe("Chip", () => {
  it("reflects selected via aria-pressed", () => {
    const w = mount(Chip, { props: { selected: true }, slots: { default: "FLAC" } })
    expect(w.attributes("aria-pressed")).toBe("true")
    expect(w.attributes("role")).toBe("button")
  })

  it("activates with Enter and Space", async () => {
    const w = mount(Chip)
    await w.trigger("keydown", { key: "Enter" })
    await w.trigger("keydown", { key: " " })
    expect(w.emitted("click")).toHaveLength(2)
  })

  it("emits click on mouse click", async () => {
    const w = mount(Chip)
    await w.trigger("click")
    expect(w.emitted("click")).toHaveLength(1)
  })

  it("remove button emits remove and not click", async () => {
    const w = mount(Chip, { props: { removable: true } })
    await w.find(".chip-remove").trigger("click")
    expect(w.emitted("remove")).toHaveLength(1)
    expect(w.emitted("click")).toBeUndefined()
  })
})
