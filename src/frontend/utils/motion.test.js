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

  it("with an origin, reveals the new view as a circle growing from that point", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    vi.stubGlobal("innerWidth", 1000)
    vi.stubGlobal("innerHeight", 600)
    document.startViewTransition = vi.fn((cb) => {
      cb()
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve() }
    })
    const animate = vi.fn()
    document.documentElement.animate = animate
    await withViewTransition(() => {}, { origin: { x: 900, y: 40 } })
    expect(animate).toHaveBeenCalledTimes(1)
    const [frames, opts] = animate.mock.calls[0]
    expect(opts.pseudoElement).toBe("::view-transition-new(root)")
    expect(frames.clipPath[0]).toBe("circle(0px at 900px 40px)")
    // radius reaches the farthest corner (bottom-left): hypot(900, 560)
    expect(frames.clipPath[1]).toBe(`circle(${Math.hypot(900, 560)}px at 900px 40px)`)
    delete document.documentElement.animate
  })

  it("without an origin it does not run the reveal animation", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    document.startViewTransition = vi.fn((cb) => {
      cb()
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve() }
    })
    const animate = vi.fn()
    document.documentElement.animate = animate
    await withViewTransition(() => {})
    expect(animate).not.toHaveBeenCalled()
    delete document.documentElement.animate
  })

  it("marks the root data-reveal=circle during a reveal and clears it afterwards", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    let during
    document.startViewTransition = vi.fn((cb) => {
      cb()
      during = document.documentElement.dataset.reveal
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve() }
    })
    document.documentElement.animate = vi.fn()
    await withViewTransition(() => {}, { origin: { x: 1, y: 1 } })
    expect(during).toBe("circle")
    expect(document.documentElement.dataset.reveal).toBeUndefined()
    delete document.documentElement.animate
  })

  it("clears data-reveal even when the update throws", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })))
    document.startViewTransition = vi.fn((cb) => {
      const done = Promise.resolve().then(cb)
      return { ready: done.catch(() => {}), finished: done, updateCallbackDone: done }
    })
    await expect(
      withViewTransition(() => { throw new Error("boom") }, { origin: { x: 1, y: 1 } })
    ).rejects.toThrow("boom")
    expect(document.documentElement.dataset.reveal).toBeUndefined()
  })
})
