import { describe, it, expect, afterEach, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import crypto from "node:crypto"
import { fetchEngine } from "../../../scripts/fetch-engine.mjs"

const BODY = Buffer.from("engine bytes")
const sha256 = crypto.createHash("sha256").update(BODY).digest("hex")
const manifest = {
  version: "9",
  baseUrl: "https://example.test/v9",
  binaries: { "win32-x64": { file: "e-win.exe", sha256 } },
}
const respond = (body) => vi.fn(async () => new Response(body))

const dirs = []
function tmp() {
  dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), "ev-fetch-")))
  return dirs.at(-1)
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

const run = (outDir, fetch, extra = {}) =>
  fetchEngine({ platform: "win32", arch: "x64", manifest, outDir, fetch, ...extra })

describe("fetchEngine", () => {
  it("writes the verified binary and skips a second download", async () => {
    const dir = tmp()
    const fetch = respond(BODY)
    const file = await run(dir, fetch)
    expect(file).toBe(path.join(dir, "echovault-engine.exe"))
    expect(fs.readFileSync(file)).toEqual(BODY)
    await run(dir, fetch)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith("https://example.test/v9/e-win.exe")
  })

  it("rejects a checksum mismatch and leaves no file", async () => {
    const dir = tmp()
    await expect(run(dir, respond("tampered"))).rejects.toThrow(/checksum/)
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it("fails for a platform the release has no binary for", async () => {
    await expect(run(tmp(), respond(BODY), { platform: "darwin", arch: "arm64" })).rejects.toThrow(/darwin-arm64/)
  })
})
