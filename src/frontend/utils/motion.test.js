import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { prefersReducedMotion, withViewTransition } from "./motion.js"

describe("motion utils", () => {
  beforeEach(() => {
    delete document.documentElement.dataset.motion
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    delete document.startViewTransition
  })

  it("prefersReducedMotion is false by default", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    expect(prefersReducedMotion()).toBe(false)
  })

  it("is true when data-motion=reduced", () => {
    document.documentElement.dataset.motion = "reduced"
    expect(prefersReducedMotion()).toBe(true)
  })

  it("is true when the OS asks for reduced motion", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })))
    expect(prefersReducedMotion()).toBe(true)
  })

  it("withViewTransition uses startViewTransition once when motion is normal", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    const update = vi.fn()
    document.startViewTransition = vi.fn((cb) => {
      const done = Promise.resolve().then(cb)
      return { finished: done, updateCallbackDone: done }
    })
    await withViewTransition(update)
    expect(document.startViewTransition).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it("skips the transition when motion is reduced", async () => {
    document.documentElement.dataset.motion = "reduced"
    document.startViewTransition = vi.fn()
    const update = vi.fn()
    await withViewTransition(update)
    expect(document.startViewTransition).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it("runs update directly when the API is unsupported", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    const update = vi.fn()
    await withViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it("rejects, rather than hangs, when update throws", async () => {
    document.documentElement.dataset.motion = "reduced"
    await expect(
      withViewTransition(() => {
        throw new Error("boom")
      })
    ).rejects.toThrow("boom")
  })
})
