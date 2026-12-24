import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import { useIdle } from "./useIdle.js"

function host() {
  let api
  const wrapper = mount({ setup: () => ((api = useIdle(3000)), () => null) })
  return { wrapper, idle: () => api.idle.value }
}

describe("useIdle", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("goes idle after the delay and wakes on input", () => {
    const { idle, wrapper } = host()
    vi.advanceTimersByTime(2999)
    expect(idle()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(idle()).toBe(true)
    window.dispatchEvent(new Event("pointermove"))
    expect(idle()).toBe(false)
    wrapper.unmount()
  })

  it("leaves no timer or listener behind", () => {
    const remove = vi.spyOn(window, "removeEventListener")
    const { wrapper } = host()
    wrapper.unmount()
    expect(remove.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(["pointermove", "pointerdown", "keydown", "wheel"])
    )
    expect(vi.getTimerCount()).toBe(0)
  })
})
