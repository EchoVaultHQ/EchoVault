import { describe, it, expect, vi, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

vi.mock("electron", () => ({ app: { getAppPath: () => "/app" } }))

import { bundledEnginePath, engineStatus } from "./engineInstall.js"

const none = () => false
const opts = { env: {}, resourcesPath: "/res", appPath: "/app", platform: "linux" }

describe("bundledEnginePath", () => {
  it("prefers the override, then resources, then the app folder", () => {
    const res = path.join("/res", "engine", "echovault-engine")
    const dev = path.join("/app", "resources", "engine", "echovault-engine")
    const all = () => true
    expect(bundledEnginePath({ ...opts, env: { ECHOVAULT_ENGINE_PATH: "/mine" }, exists: all })).toBe("/mine")
    expect(bundledEnginePath({ ...opts, exists: all })).toBe(res)
    expect(bundledEnginePath({ ...opts, exists: (p) => p === dev })).toBe(dev)
    expect(bundledEnginePath({ ...opts, exists: none })).toBeNull()
  })

  it("adds .exe on Windows", () => {
    expect(bundledEnginePath({ ...opts, platform: "win32", exists: () => true })).toMatch(/echovault-engine\.exe$/)
  })
})

describe("engineStatus", () => {
  const dirs = []
  afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

  it("is installed only when the bundled file is there", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ev-engine-"))
    dirs.push(dir)
    const at = { ...opts, resourcesPath: dir, appPath: dir, platformKey: "linux-x64" }
    expect(await engineStatus(at)).toMatchObject({ supported: true, installed: false, path: null })
    fs.mkdirSync(path.join(dir, "engine"))
    fs.writeFileSync(path.join(dir, "engine", "echovault-engine"), "x")
    expect(await engineStatus(at)).toMatchObject({ supported: true, installed: true })
  })

  it("is unsupported where no engine is built", async () => {
    expect(await engineStatus({ ...opts, platformKey: null, exists: none })).toMatchObject({
      supported: false,
      installed: false,
    })
  })
})
