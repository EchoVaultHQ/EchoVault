import { describe, it, expect, vi } from "vitest"
import { mount } from "@vue/test-utils"
import DetailHeader from "./DetailHeader.vue"

vi.mock("../../utils/palette.js", () => ({ extractPalette: vi.fn(async () => null) }))


describe("DetailHeader", () => {
  it("renders the title as the page heading, with the caller's class", () => {
    const w = mount(DetailHeader, { props: { title: "Blue", titleClass: "album-title" } })
    expect(w.get("h1.album-title").text()).toBe("Blue")
  })

  it("omits empty kicker, subtitle, meta and actions", () => {
    const w = mount(DetailHeader, { props: { title: "Blue" } })
    for (const c of [".detail-kicker", ".detail-sub", ".detail-meta", ".detail-actions"]) {
      expect(w.find(c).exists(), c).toBe(false)
    }
  })

  it("renders its slots", () => {
    const w = mount(DetailHeader, {
      props: { title: "Blue", kicker: "Album", subtitle: "Joni" },
      slots: { art: "<img class='a'>", meta: "3 tracks", actions: "<button class='b'>Play</button>" }
    })
    expect(w.get(".detail-kicker").text()).toBe("Album")
    expect(w.get(".detail-sub").text()).toBe("Joni")
    expect(w.get(".detail-meta").text()).toBe("3 tracks")
    expect(w.find(".a").exists() && w.find(".detail-actions .b").exists()).toBe(true)
  })
})
