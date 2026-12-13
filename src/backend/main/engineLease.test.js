import { describe, it, expect, vi, beforeEach } from "vitest"

const h = vi.hoisted(() => ({ startEngine: vi.fn(), stopEngine: vi.fn(), getEngine: vi.fn() }))
vi.mock("./engine.js", () => ({ startEngine: h.startEngine, stopEngine: h.stopEngine, getEngine: h.getEngine }))

import { leaseEngine, releaseEngine, engineHolders } from "./engineLease.js"

const engine = () => ({ request: vi.fn(async () => ({ event: "ack" })) })

beforeEach(async () => {
  vi.clearAllMocks()
  // leave no holder behind from a previous test
  for (const holder of engineHolders()) await releaseEngine(holder)
  vi.clearAllMocks()
})

describe("engine lease", () => {
  it("starts the engine for the first holder and returns it", async () => {
    const e = engine()
    h.startEngine.mockResolvedValue(e)
    expect(await leaseEngine("playback", { installedPath: "/x" })).toBe(e)
    expect(h.startEngine).toHaveBeenCalledWith({ installedPath: "/x" })
    expect(engineHolders()).toEqual(["playback"])
  })

  it("does not record a holder when the engine fails to start", async () => {
    h.startEngine.mockRejectedValue(Object.assign(new Error("nope"), { code: "not_found" }))
    await expect(leaseEngine("scan")).rejects.toMatchObject({ code: "not_found" })
    expect(engineHolders()).toEqual([])
  })

  it("stops the process only when the last holder lets go", async () => {
    h.startEngine.mockResolvedValue(engine())
    await leaseEngine("playback")
    await leaseEngine("scan")
    expect(await releaseEngine("playback")).toBe(false)
    expect(h.stopEngine).not.toHaveBeenCalled()
    expect(await releaseEngine("scan")).toBe(true)
    expect(h.stopEngine).toHaveBeenCalledTimes(1)
  })

  it("tells a still-held engine to stop playing when a holder lets go", async () => {
    const e = engine()
    h.startEngine.mockResolvedValue(e)
    h.getEngine.mockReturnValue(e)
    await leaseEngine("playback")
    await leaseEngine("scan")
    await releaseEngine("playback")
    expect(e.request).toHaveBeenCalledWith("stop")
  })

  it("copes with the engine being gone when it tries to silence it", async () => {
    const e = { request: vi.fn(async () => { throw new Error("not running") }) }
    h.startEngine.mockResolvedValue(e)
    h.getEngine.mockReturnValue(e)
    await leaseEngine("playback")
    await leaseEngine("scan")
    await expect(releaseEngine("playback")).resolves.toBe(false)
  })

  it("is harmless to release a holder twice, or one that never held it", async () => {
    h.startEngine.mockResolvedValue(engine())
    await leaseEngine("scan")
    await releaseEngine("scan")
    await expect(releaseEngine("scan")).resolves.toBe(true)
    await expect(releaseEngine("nobody")).resolves.toBe(true)
  })
})
