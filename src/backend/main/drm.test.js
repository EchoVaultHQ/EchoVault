import { describe, expect, it, vi } from "vitest"
import { startDrm, whenDrmReady } from "./drm.js"

describe("drm", () => {
  it("is not ready before it was started", async () => {
    await expect(whenDrmReady()).resolves.toBe(false)
  })

  it("is ready once the Widevine component is installed", async () => {
    startDrm({ whenReady: vi.fn(async () => {}), status: () => ({}) })
    await expect(whenDrmReady()).resolves.toBe(true)
  })

  it("resolves false, never rejects, when the CDM cannot be installed", async () => {
    startDrm({ whenReady: vi.fn(async () => { throw new Error("offline") }), status: () => ({}) })
    await expect(whenDrmReady()).resolves.toBe(false)
  })

  it("resolves false on stock Electron, which has no components API", async () => {
    startDrm(undefined)
    await expect(whenDrmReady()).resolves.toBe(false)
  })
})
