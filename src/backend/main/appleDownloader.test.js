import { describe, it, expect, vi } from "vitest"
import fs from "node:fs"
import { appleSupport, detectWsl2 } from "./appleDownloader.js"

describe("apple-fairplay-manifest.json", () => {
  it("contains valid 64-hex SHA-256 hashes for all entries", () => {
    const manifest = JSON.parse(fs.readFileSync("apple-fairplay-manifest.json", "utf8"))
    expect(manifest.files.length).toBe(22)
    for (const file of manifest.files) {
      expect(file.sha256, file.name).toMatch(/^[0-9a-f]{64}$/)
    }
  })
})

describe("appleSupport", () => {
  it("supports linux x64 natively", async () => {
    const sup = await appleSupport({ platform: "linux", arch: "x64" })
    expect(sup).toEqual({ supported: true, mode: "linux-native" })
  })

  it("supports win32 x64 via WSL2 when a distro is installed", async () => {
    const sup = await appleSupport({
      platform: "win32",
      arch: "x64",
      wslCheck: async () => ({ available: true, distro: "Ubuntu", arch: "x86_64" }),
    })
    expect(sup).toEqual({ supported: true, mode: "win-wsl2", distro: "Ubuntu" })
  })

  it("reports wsl2-missing on win32 without WSL2", async () => {
    const sup = await appleSupport({
      platform: "win32",
      arch: "x64",
      wslCheck: async () => ({ available: false, reason: "wsl2-missing" }),
    })
    expect(sup).toEqual({ supported: false, reason: "wsl2-missing", mode: null })
  })

  it("excludes macOS and non-x64 architectures", async () => {
    expect(await appleSupport({ platform: "darwin", arch: "x64" })).toEqual({
      supported: false,
      reason: "platform",
      mode: null,
    })
    expect(await appleSupport({ platform: "linux", arch: "arm64" })).toEqual({
      supported: false,
      reason: "arch",
      mode: null,
    })
  })
})

describe("detectWsl2", () => {
  it("ignores docker-desktop and strips UTF-16 NUL bytes", async () => {
    const mockExec = vi.fn(async (_cmd, args) => {
      if (args[0] === "-l") return "d\0o\0c\0k\0e\0r\0-\0d\0e\0s\0k\0t\0o\0p\0\r\nU\0b\0u\0n\0t\0u\0\r\n"
      return "x86_64\n"
    })
    const res = await detectWsl2(mockExec)
    expect(res.available).toBe(true)
    expect(res.distro).toBe("Ubuntu")
  })
})
