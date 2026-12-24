import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect } from "vitest"
import { readWindowState, writeWindowState } from "./windowState.js"

const screen = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }]
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ws-")), "window.json")
const win = (bounds, maximized = false) => ({
  isResizable: () => true,
  isDestroyed: () => false,
  isMaximized: () => maximized,
  getNormalBounds: () => bounds,
})

describe("window state", () => {
  it("round-trips size, position and maximized", () => {
    const f = file()
    writeWindowState(f, win({ x: 10, y: 20, width: 900, height: 700 }, true))
    expect(readWindowState(f, screen)).toEqual({ x: 10, y: 20, width: 900, height: 700, maximized: true })
  })

  it("drops a position that is on no screen", () => {
    const f = file()
    writeWindowState(f, win({ x: 5000, y: 20, width: 900, height: 700 }))
    expect(readWindowState(f, screen)).toEqual({ width: 900, height: 700, maximized: false })
  })

  it("does not save the fixed-size mini player", () => {
    const f = file()
    writeWindowState(f, { ...win({ x: 0, y: 0, width: 350, height: 500 }), isResizable: () => false })
    expect(readWindowState(f, screen)).toBe(null)
  })

  it("ignores a missing, broken or too small file", () => {
    const f = file()
    expect(readWindowState(f, screen)).toBe(null)
    fs.writeFileSync(f, "nope")
    expect(readWindowState(f, screen)).toBe(null)
    fs.writeFileSync(f, JSON.stringify({ width: 10, height: 10 }))
    expect(readWindowState(f, screen)).toBe(null)
  })
})
