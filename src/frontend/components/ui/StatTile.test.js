import { nextTick } from "vue"
import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { Music } from "@lucide/vue"
import StatTile from "./StatTile.vue"

describe("StatTile", () => {
  it("renders label and value (small values skip the count-up)", () => {
    const w = mount(StatTile, { props: { icon: Music, value: 1, label: "Tracks" } })
    expect(w.find(".stat-label").text()).toBe("Tracks")
    expect(w.find(".stat-value").text()).toBe("1")
  })

  it("counts up to larger values", async () => {
    const w = mount(StatTile, { props: { icon: Music, value: 500, label: "Tracks" } })
    await new Promise((r) => setTimeout(r, 1200))
    await nextTick()
    expect(w.find(".stat-value").text()).toBe("500")
  })
})
