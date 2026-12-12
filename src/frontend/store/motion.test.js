import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useMotionStore } from "./motion.js"

describe("useMotionStore", () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.motion
    setActivePinia(createPinia())
  })

  it("defaults to full motion", () => {
    const store = useMotionStore()
    expect(store.reduceMotion).toBe(false)
    expect(document.documentElement.dataset.motion).toBeUndefined()
  })

  it("setReduceMotion(true) persists and sets the attribute", () => {
    const store = useMotionStore()
    store.setReduceMotion(true)
    expect(store.reduceMotion).toBe(true)
    expect(localStorage.getItem("reduceMotion")).toBe("1")
    expect(document.documentElement.dataset.motion).toBe("reduced")
  })

  it("setReduceMotion(false) clears the attribute", () => {
    const store = useMotionStore()
    store.setReduceMotion(true)
    store.setReduceMotion(false)
    expect(localStorage.getItem("reduceMotion")).toBe("0")
    expect(document.documentElement.dataset.motion).toBeUndefined()
  })

  it("reads the stored value on init", () => {
    localStorage.setItem("reduceMotion", "1")
    const store = useMotionStore()
    expect(store.reduceMotion).toBe(true)
    expect(document.documentElement.dataset.motion).toBe("reduced")
  })
})
