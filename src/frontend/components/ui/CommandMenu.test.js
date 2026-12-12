import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { Music } from "@lucide/vue"
import CommandMenu from "./CommandMenu.vue"

const items = [
  { id: "a", label: "Go to Home", icon: Music },
  { id: "b", label: "Open Settings", icon: Music },
]

describe("CommandMenu", () => {
  it("is hidden when closed and lists items when open", () => {
    expect(mount(CommandMenu, { props: { open: false, items } }).find(".command-menu").exists()).toBe(false)
    const w = mount(CommandMenu, { props: { open: true, items, active: 1 } })
    expect(w.findAll(".cmd-item")).toHaveLength(2)
    expect(w.findAll(".cmd-item")[1].classes()).toContain("active")
  })

  it("emits run on click and shows the empty message", async () => {
    const w = mount(CommandMenu, { props: { open: true, items, empty: "none" } })
    await w.findAll(".cmd-item")[0].trigger("click")
    expect(w.emitted("run")[0][0].id).toBe("a")
    const e = mount(CommandMenu, { props: { open: true, items: [], empty: "none" } })
    expect(e.find(".cmd-empty").text()).toBe("none")
  })
})
