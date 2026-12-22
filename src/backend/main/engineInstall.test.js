import { describe, it, expect, vi, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import crypto from "node:crypto"

vi.mock("electron", () => ({ app: { getPath: vi.fn(() => "/unused") } }))

import { enginePlatformKey, installedEnginePath, engineStatus, installEngine } from "./engineInstall.js"

const BODY = Buffer.from("not really an engine, but bytes are bytes")
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex")

const manifest = {
  version: "9.9.9",
  baseUrl: "https://example.test/releases/v9.9.9",
  binaries: { "win32-x64": { file: "engine.exe", sha256: sha(BODY), bytes: BODY.length } },
}

const dirs = []
function tmp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ev-engine-"))
  dirs.push(d)
  return d
}
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true })
})

/** A `download` that writes `body` to dest and reports its size, like the real one. */
const fakeDownload = (body = BODY) =>
  vi.fn(async (_url, dest, onBytes) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, body)
    onBytes(body.length)
  })

const base = (userData) => ({ manifest, platformKey: "win32-x64", userData })

describe("enginePlatformKey", () => {
  it("names the platforms an engine ships for, and nothing else", () => {
    expect(enginePlatformKey("win32", "x64")).toBe("win32-x64")
    // No Mac binary in the pinned release yet.
    expect(enginePlatformKey("darwin", "arm64")).toBeNull()
    expect(enginePlatformKey("linux", "x64")).toBe("linux-x64")
    expect(enginePlatformKey("darwin", "x64")).toBeNull()
    expect(enginePlatformKey("win32", "arm64")).toBeNull()
  })
})

describe("installedEnginePath", () => {
  it("keeps each version in its own folder under userData", () => {
    const p = installedEnginePath(base("/data"))
    expect(p).toBe(path.join("/data", "engine", "9.9.9", "engine.exe"))
  })
  it("is null where there is no engine", () => {
    expect(installedEnginePath({ manifest, userData: "/data", platformKey: null })).toBeNull()
  })
})

describe("engineStatus", () => {
  it("is not installed before the download", async () => {
    const s = await engineStatus(base(tmp()))
    expect(s).toMatchObject({ supported: true, installed: false, version: "9.9.9", bytes: BODY.length })
  })

  it("is installed once the file is there and matches", async () => {
    const userData = tmp()
    await installEngine(() => {}, { ...base(userData), download: fakeDownload() })
    expect((await engineStatus(base(userData))).installed).toBe(true)
  })

  it("does not trust a file that does not match the pinned checksum", async () => {
    const userData = tmp()
    const file = installedEnginePath(base(userData))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "tampered")
    expect((await engineStatus(base(userData))).installed).toBe(false)
  })

  it("reports an unsupported machine without throwing", async () => {
    const s = await engineStatus({ manifest, platformKey: null, userData: tmp() })
    expect(s).toMatchObject({ supported: false, installed: false, path: null })
  })
})

describe("installEngine", () => {
  it("downloads from the pinned release URL and reports progress up to 100", async () => {
    const userData = tmp()
    const download = fakeDownload()
    const seen = []
    const file = await installEngine((p) => seen.push(p.pct), { ...base(userData), download })
    expect(download.mock.calls[0][0]).toBe("https://example.test/releases/v9.9.9/engine.exe")
    expect(fs.readFileSync(file)).toEqual(BODY)
    expect(seen.at(-1)).toBe(100)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
  })

  it("does not download again when a verified copy is already there", async () => {
    const userData = tmp()
    await installEngine(() => {}, { ...base(userData), download: fakeDownload() })
    const second = fakeDownload()
    await installEngine(() => {}, { ...base(userData), download: second })
    expect(second).not.toHaveBeenCalled()
  })

  it("deletes a download that fails the checksum, and says so", async () => {
    const userData = tmp()
    const file = installedEnginePath(base(userData))
    await expect(
      installEngine(() => {}, { ...base(userData), download: fakeDownload(Buffer.from("evil")) })
    ).rejects.toThrow(/checksum mismatch/)
    expect(fs.existsSync(file)).toBe(false)
  })

  it("replaces a corrupt copy", async () => {
    const userData = tmp()
    const file = installedEnginePath(base(userData))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "half a file")
    const download = fakeDownload()
    await installEngine(() => {}, { ...base(userData), download })
    expect(download).toHaveBeenCalledTimes(1)
    expect(fs.readFileSync(file)).toEqual(BODY)
  })

  it("retries a transient failure", async () => {
    vi.useFakeTimers()
    try {
      const userData = tmp()
      const good = fakeDownload()
      const download = vi
        .fn()
        .mockRejectedValueOnce(new Error("download failed: HTTP 404 for x"))
        .mockImplementation(good)
      const p = installEngine(() => {}, { ...base(userData), download })
      await vi.advanceTimersByTimeAsync(1500)
      await p
      expect(download).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("gives up at once on a non-transient failure", async () => {
    const download = vi.fn().mockRejectedValue(new Error("download failed: HTTP 403 for x"))
    await expect(installEngine(() => {}, { ...base(tmp()), download })).rejects.toThrow(/403/)
    expect(download).toHaveBeenCalledTimes(1)
  })

  it("removes older versions after a good install", async () => {
    const userData = tmp()
    const old = path.join(userData, "engine", "0.0.1")
    fs.mkdirSync(old, { recursive: true })
    fs.writeFileSync(path.join(old, "engine.exe"), "old")
    await installEngine(() => {}, { ...base(userData), download: fakeDownload() })
    expect(fs.existsSync(old)).toBe(false)
    expect(fs.readdirSync(path.join(userData, "engine"))).toEqual(["9.9.9"])
  })

  it("refuses on a platform without an engine", async () => {
    await expect(installEngine(() => {}, { manifest, platformKey: null, userData: tmp() })).rejects.toThrow(/not available/)
  })
})

describe("ECHOVAULT_ENGINE_PATH (development shortcut)", () => {
  const withFile = () => {
    const f = path.join(tmp(), "my-engine.exe")
    fs.writeFileSync(f, "a local build, not the pinned bytes")
    return f
  }

  it("counts a local build as installed, whatever its checksum, and says so", async () => {
    const f = withFile()
    const s = await engineStatus({ ...base(tmp()), env: { ECHOVAULT_ENGINE_PATH: f } })
    expect(s).toMatchObject({ supported: true, installed: true, path: f, override: true })
  })

  it("works on a machine the release has no binary for", async () => {
    const f = withFile()
    const s = await engineStatus({ manifest, platformKey: null, userData: tmp(), env: { ECHOVAULT_ENGINE_PATH: f } })
    expect(s).toMatchObject({ supported: true, installed: true })
  })

  it("does not download anything", async () => {
    const f = withFile()
    const download = fakeDownload()
    const got = await installEngine(() => {}, { ...base(tmp()), download, env: { ECHOVAULT_ENGINE_PATH: f } })
    expect(got).toBe(f)
    expect(download).not.toHaveBeenCalled()
  })

  it("is ignored when the path does not exist, so the normal install applies", async () => {
    const s = await engineStatus({ ...base(tmp()), env: { ECHOVAULT_ENGINE_PATH: "/no/such/engine" } })
    expect(s).toMatchObject({ installed: false, version: "9.9.9" })
    expect(s.override).toBeUndefined()
  })

  it("is ignored when unset", async () => {
    expect((await engineStatus({ ...base(tmp()), env: {} })).override).toBeUndefined()
  })
})
