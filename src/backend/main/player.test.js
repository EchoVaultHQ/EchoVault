import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "fs"
import { playTrack, getFileSize } from "./player.js"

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
