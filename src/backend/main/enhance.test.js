import { describe, it, expect, vi } from "vitest"
import path from "node:path"
import { EventEmitter } from "node:events"

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock("node:child_process", () => ({ spawn: spawnMock, default: { spawn: spawnMock } }))

import { enhancedOutputPath, sanitizeFileName, uniqueOutputPath, startInference, moveFile } from "./enhance.js"

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = vi.fn(() => {
    child.emit("close", null)
  })
  return child
}

const args = { binaryPath: "b", modelPath: "m", configPath: "c", input: "i", output: "o" }

describe("enhancedOutputPath", () => {
  it("appends _reconstructed and switches the extension to .flac", () => {
    expect(enhancedOutputPath("/music/song.mp3")).toBe(path.join("/music", "song_reconstructed.flac"))
  })

  it("works regardless of the source extension", () => {
    expect(enhancedOutputPath("/music/track.m4a")).toBe(path.join("/music", "track_reconstructed.flac"))
  })
})

describe("sanitizeFileName", () => {
  it("strips reserved characters", () => {
    expect(sanitizeFileName('a<b>:"c"/d\\e|f?g*h')).toBe("abcdefgh")
  })
  it("strips control chars and trailing dots/spaces", () => {
    expect(sanitizeFileName("ab\u0001c. ")).toBe("abc")
  })
  it("falls back to track when empty", () => {
    expect(sanitizeFileName("...")).toBe("track")
  })
})

describe("uniqueOutputPath", () => {
  it("builds the base name", () => {
    expect(uniqueOutputPath("/o", "/x/Song.mp3", () => false)).toBe(path.join("/o", "Song_reconstructed.flac"))
  })
  it("adds a counter on collision", () => {
    const first = path.join("/o", "Song_reconstructed.flac")
    expect(uniqueOutputPath("/o", "/x/Song.mp3", (p) => p === first)).toBe(
      path.join("/o", "Song_reconstructed (2).flac")
    )
  })
  it("keeps counting", () => {
    const taken = new Set([
      path.join("/o", "Song_reconstructed.flac"),
      path.join("/o", "Song_reconstructed (2).flac"),
    ])
    expect(uniqueOutputPath("/o", "/x/Song.mp3", (p) => taken.has(p))).toBe(
      path.join("/o", "Song_reconstructed (3).flac")
    )
  })
  it("preserves unicode names", () => {
    expect(uniqueOutputPath("/o", "/x/曲 名.mp3", () => false)).toBe(path.join("/o", "曲 名_reconstructed.flac"))
  })
})

describe("startInference", () => {
  it("reports progress and resolves on exit 0", async () => {
    const child = fakeChild()
    spawnMock.mockReturnValueOnce(child)
    const onProgress = vi.fn()
    const { promise } = startInference(args, onProgress)
    child.stdout.emit("data", Buffer.from("PROGRESS 40\nPROGRESS 80\n"))
    child.emit("close", 0)
    await expect(promise).resolves.toBeUndefined()
    expect(onProgress).toHaveBeenNthCalledWith(1, 40)
    expect(onProgress).toHaveBeenNthCalledWith(2, 80)
  })

  it("maps stderr ERROR codes to messages", async () => {
    const child = fakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { promise } = startInference(args, () => {})
    child.stderr.emit("data", Buffer.from("ERROR MODEL_NOT_FOUND x"))
    child.emit("close", 2)
    await expect(promise).rejects.toThrow("Enhancement model files are missing or corrupt.")
  })

  it("cancel kills the child and rejects with canceled", async () => {
    const child = fakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { promise, cancel } = startInference(args, () => {})
    cancel()
    expect(child.kill).toHaveBeenCalled()
    await expect(promise).rejects.toMatchObject({ canceled: true, message: "canceled" })
  })
})

describe("moveFile", () => {
  it("renames when possible", () => {
    const fsImpl = { renameSync: vi.fn(), copyFileSync: vi.fn(), unlinkSync: vi.fn() }
    moveFile("a", "b", fsImpl)
    expect(fsImpl.renameSync).toHaveBeenCalledWith("a", "b")
    expect(fsImpl.copyFileSync).not.toHaveBeenCalled()
  })

  it("falls back to copy + unlink across devices", () => {
    const fsImpl = {
      renameSync: vi.fn(() => {
        throw Object.assign(new Error("x"), { code: "EXDEV" })
      }),
      copyFileSync: vi.fn(),
      unlinkSync: vi.fn(),
    }
    moveFile("a", "b", fsImpl)
    expect(fsImpl.copyFileSync).toHaveBeenCalledWith("a", "b")
    expect(fsImpl.unlinkSync).toHaveBeenCalledWith("a")
  })

  it("rethrows other errors", () => {
    const fsImpl = {
      renameSync: vi.fn(() => {
        throw Object.assign(new Error("denied"), { code: "EACCES" })
      }),
    }
    expect(() => moveFile("a", "b", fsImpl)).toThrow("denied")
  })
})
