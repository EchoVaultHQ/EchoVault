import { describe, it, expect } from "vitest"
import { mountWithPlugins } from "../test-helpers.js"
import EqualizerPanel from "./EqualizerPanel.vue"
import { EQ_BANDS } from "../utils/eqPresets.js"

const props = (over = {}) => ({
  bands: EQ_BANDS.map(() => 0),
  preset: "Flat",
  enabled: true,
  ...over,
})

describe("EqualizerPanel", () => {
  it("renders one slider per band, a dB axis and a response curve", () => {
    const w = mountWithPlugins(EqualizerPanel, { props: props() })
    expect(w.findAll(".eq-slider")).toHaveLength(EQ_BANDS.length)
    expect(w.findAll(".eq-axis span")).toHaveLength(5)
    expect(w.find(".curve-line").attributes("d")).toMatch(/^M /)
  })

  it("emits update-band with a number and reshapes the curve when bands change", async () => {
    const w = mountWithPlugins(EqualizerPanel, { props: props() })
    const flat = w.find(".curve-line").attributes("d")
    const slider = w.findAll(".eq-slider")[2]
    slider.element.value = "6"
    await slider.trigger("input")
    expect(w.emitted("update-band")[0]).toEqual([2, 6])
    const bands = EQ_BANDS.map((_, i) => (i === 2 ? 6 : 0))
    await w.setProps({ bands })
    expect(w.find(".curve-line").attributes("d")).not.toBe(flat)
  })

  it("disables sliders when the equalizer is off", () => {
    const w = mountWithPlugins(EqualizerPanel, { props: props({ enabled: false }) })
    expect(w.find(".eq-slider").attributes("disabled")).toBeDefined()
    expect(w.classes()).toContain("disabled")
  })
})

// jsdom does no layout, so this guards the cause of a real bug by its source:
// an <svg> ignores left/right: 0, and without an explicit width the response
// curve rendered 160px wide (checked in Chromium), covering two bands of ten.
describe("EqualizerPanel curve width", () => {
  it("gives the curve svg an explicit full width", async () => {
    const { readFileSync } = await import("node:fs")
    const { resolve } = await import("node:path")
    // (import.meta.url is not a file: URL under jsdom; vitest runs from the repo root.)
    const source = readFileSync(resolve(process.cwd(), "src/frontend/components/EqualizerPanel.vue"), "utf8")
    const rule = source.match(/\.eq-curve\s*\{([^}]*)\}/g).join("\n")
    expect(rule).toMatch(/width:\s*100%/)
  })
})

