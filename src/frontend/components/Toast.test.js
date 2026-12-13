import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import Toast from "./Toast.vue"

const fire = (message, type) =>
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } }))

describe("Toast", () => {
  afterEach(() => vi.useRealTimers())

  it("shows the message with its type and hides after the duration", async () => {
    vi.useFakeTimers()
    const w = mount(Toast)
    expect(w.find(".toast").exists()).toBe(false)
    fire("Saved", "success")
    await w.vm.$nextTick()
    expect(w.find(".toast").classes()).toContain("success")
    expect(w.find(".toast-message").text()).toBe("Saved")
    vi.advanceTimersByTime(4100)
    await w.vm.$nextTick()
    expect(w.find(".toast").exists()).toBe(false)
    w.unmount()
  })

  it("a newer toast is not cut short by the previous timer, and click dismisses", async () => {
    vi.useFakeTimers()
    const w = mount(Toast)
    fire("first", "info")
    vi.advanceTimersByTime(3000)
    fire("second", "error")
    await w.vm.$nextTick()
    vi.advanceTimersByTime(2000) // past the first toast's original 4s
    await w.vm.$nextTick()
    expect(w.find(".toast-message").text()).toBe("second")
    await w.find(".toast").trigger("click")
    expect(w.find(".toast").exists()).toBe(false)
    w.unmount()
  })

  it("shows an optional action button that runs its handler and dismisses the toast", async () => {
    vi.useFakeTimers()
    const w = mount(Toast)
    const handler = vi.fn()
    document.dispatchEvent(
      new CustomEvent("show-toast", { detail: { message: "Queue replaced", action: { label: "Undo", handler } } })
    )
    await w.vm.$nextTick()
    const btn = w.find(".toast-action")
    expect(btn.text()).toBe("Undo")
    await btn.trigger("click")
    expect(handler).toHaveBeenCalledOnce()
    await w.vm.$nextTick()
    expect(w.find(".toast").exists()).toBe(false)
    w.unmount()
  })
})
