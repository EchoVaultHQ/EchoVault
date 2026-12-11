import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import Slider from "./Slider.vue"

// jsdom has no PointerEvent; dispatch MouseEvents under the pointer event names.
function fire(w, type, { clientX = 0, pointerId = 1 } = {}) {
  const e = new MouseEvent(type, { clientX, bubbles: true })
  Object.defineProperty(e, "pointerId", { value: pointerId })
  w.element.dispatchEvent(e)
  return w.vm.$nextTick()
}

function mountSlider(props = {}) {
  const w = mount(Slider, { props: { modelValue: 0.5, ariaLabel: "Seek", ...props } })
  vi.spyOn(w.element, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, width: 200, height: 8, right: 200, bottom: 8,
  })
  return w
}

describe("Slider", () => {
  afterEach(() => vi.restoreAllMocks())

  it("drives the fill with a --p variable, not a width", () => {
    const w = mountSlider({ modelValue: 0.5 })
    expect(w.attributes("style")).toContain("--p: 0.5")
    expect(w.find(".slider-fill").attributes("style") ?? "").not.toContain("width")
  })

  it("clamps out-of-range and NaN values", () => {
    expect(mountSlider({ modelValue: NaN }).attributes("style")).toContain("--p: 0")
    expect(mountSlider({ modelValue: -1 }).attributes("style")).toContain("--p: 0")
    expect(mountSlider({ modelValue: 2 }).attributes("style")).toContain("--p: 1")
  })

  it("exposes slider semantics in percent", () => {
    const w = mountSlider({ modelValue: 0.25 })
    expect(w.attributes("role")).toBe("slider")
    expect(w.attributes("aria-valuenow")).toBe("25")
    expect(w.attributes("aria-label")).toBe("Seek")
  })

  it("ArrowRight/ArrowLeft step the value and Home/End jump", async () => {
    const w = mountSlider({ modelValue: 0.5 })
    await w.trigger("keydown", { key: "ArrowRight" })
    await w.trigger("keydown", { key: "ArrowLeft" })
    await w.trigger("keydown", { key: "Home" })
    await w.trigger("keydown", { key: "End" })
    const v = w.emitted("update:modelValue").map((e) => e[0])
    expect(v[0]).toBeCloseTo(0.55)
    expect(v[1]).toBeCloseTo(0.45)
    expect(v[2]).toBe(0)
    expect(v[3]).toBe(1)
  })

  it("pointerdown maps the x position to a fraction and emits change on release", async () => {
    const w = mountSlider()
    await fire(w, "pointerdown", { clientX: 50 })
    expect(w.emitted("update:modelValue")[0][0]).toBeCloseTo(0.25)
    await fire(w, "pointermove", { clientX: 150 })
    expect(w.emitted("update:modelValue")[1][0]).toBeCloseTo(0.75)
    await fire(w, "pointerup", { clientX: 150 })
    expect(w.emitted("change")[0][0]).toBeCloseTo(0.75)
  })

  it("emits hover fraction while pointing and null on leave", async () => {
    const w = mountSlider()
    await fire(w, "pointermove", { clientX: 100 })
    expect(w.emitted("hover")[0][0]).toBeCloseTo(0.5)
    await fire(w, "pointerleave")
    expect(w.emitted("hover").at(-1)[0]).toBeNull()
  })

  it("emits nothing when disabled", async () => {
    const w = mountSlider({ disabled: true })
    await fire(w, "pointerdown", { clientX: 50 })
    await w.trigger("keydown", { key: "ArrowRight" })
    expect(w.emitted("update:modelValue")).toBeUndefined()
    expect(w.attributes("aria-disabled")).toBe("true")
  })
})
