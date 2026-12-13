import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import FormatBadge from "./FormatBadge.vue"

describe("FormatBadge", () => {
  it("renders label and detail with the tier class", () => {
    const w = mount(FormatBadge, {
      props: { track: { file_path: "/a.flac", bitDepth: 24, sampleRate: 96000 } },
    })
    expect(w.classes()).toContain("tier-hires")
    expect(w.text()).toContain("Hi-Res")
    expect(w.find(".detail").text()).toBe("24-bit / 96 kHz")
  })

  it("renders nothing for an unknown format", () => {
    const w = mount(FormatBadge, { props: { track: { file_path: "/a.xyz" } } })
    expect(w.html()).toBe("<!--v-if-->")
  })

  it("renders nothing for a null track", () => {
    const w = mount(FormatBadge, { props: { track: null } })
    expect(w.html()).toBe("<!--v-if-->")
  })

  it("codec shows the codec name in place of the tier word", () => {
    const w = mount(FormatBadge, { props: { track: { file_path: "/a.flac" }, codec: true } })
    expect(w.find(".label").text()).toBe("FLAC")
    expect(w.classes()).toContain("tier-lossless")
  })

  it("quiet keeps plain lossless neutral but leaves hi-res coloured", () => {
    const lossless = mount(FormatBadge, { props: { track: { file_path: "/a.flac" }, quiet: true } })
    expect(lossless.classes()).toContain("quiet")
    const hires = mount(FormatBadge, { props: { track: { file_path: "/a.flac", bitDepth: 24, sampleRate: 96000 }, quiet: true } })
    expect(hires.classes()).toContain("tier-hires")
  })
})
