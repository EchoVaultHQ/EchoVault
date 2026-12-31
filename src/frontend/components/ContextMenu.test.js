import { describe, it, expect, vi, beforeEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import ContextMenu from "./ContextMenu.vue"
import { useContextMenuStore } from "../store/contextMenu.js"

describe("ContextMenu.vue", () => {
  let store
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useContextMenuStore()
  })

  it("shows the items, runs the chosen one and closes", async () => {
    const run = vi.fn()
    const wrapper = mount(ContextMenu, { attachTo: document.body })
    store.open({ preventDefault: vi.fn(), clientX: 5, clientY: 5 }, [{ key: "a", label: "Play", icon: "span", run }])
    await flushPromises()
    expect(wrapper.find("button").text()).toBe("Play")
    await wrapper.find("button").trigger("click")
    expect(run).toHaveBeenCalled()
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
