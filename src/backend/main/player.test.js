import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "fs"
import { playTrack, getFileSize, registerPlayerHandlers } from "./player.js"

const electron = vi.hoisted(() => ({ handlers: {}, win: null }))
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp" },
  ipcMain: { handle: (name, fn) => (electron.handlers[name] = fn), on: () => {} },
  BrowserWindow: { getFocusedWindow: () => electron.win },
}))

vi.mock("fs", () => ({
  default: {
    promises: { readFile: vi.fn() },
    statSync: vi.fn(),
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe("playTrack", () => {
  it("returns an ArrayBuffer view of the file's bytes, read without blocking", async () => {
    fs.promises.readFile.mockResolvedValue(Buffer.from("hello world"))

    const result = await playTrack("/music/a.mp3")

    expect(fs.promises.readFile).toHaveBeenCalledWith("/music/a.mp3")
    expect(Buffer.from(result).toString()).toBe("hello world")
  })

  it("logs and rethrows when the file can't be read", async () => {
    fs.promises.readFile.mockRejectedValue(new Error("ENOENT"))
    await expect(playTrack("/missing.mp3")).rejects.toThrow("ENOENT")
  })
})

describe("getFileSize", () => {
  it("returns the file size in bytes", () => {
    fs.statSync.mockReturnValue({ size: 12345 })

    expect(getFileSize("/music/a.mp3")).toBe(12345)
    expect(fs.statSync).toHaveBeenCalledWith("/music/a.mp3")
  })

  it("logs and rethrows when stat fails", () => {
    fs.statSync.mockImplementation(() => {
      throw new Error("ENOENT")
    })

    expect(() => getFileSize("/missing.mp3")).toThrow("ENOENT")
  })
})

describe("mini player window", () => {
  const call = (name, ...args) => electron.handlers[name]({}, ...args)

  it("is a short card, and grows only while a panel is open", () => {
    electron.win = Object.fromEntries(
      ["setResizable", "setMinimumSize", "setMaximumSize", "setSize", "center", "setWindowButtonVisibility"].map((n) => [n, vi.fn()])
    )
    registerPlayerHandlers(electron.win)
    call("set-mini-expanded", true) // not in mini mode yet: leave the window alone
    expect(electron.win.setSize).not.toHaveBeenCalled()

    call("enable-mini-player")
    expect(electron.win.setSize).toHaveBeenLastCalledWith(350, 160)
    call("set-mini-expanded", true)
    expect(electron.win.setSize).toHaveBeenLastCalledWith(350, 500)
    call("set-mini-expanded", false)
    expect(electron.win.setSize).toHaveBeenLastCalledWith(350, 160)
    expect(electron.win.setWindowButtonVisibility).toHaveBeenLastCalledWith(false)
  })
})
