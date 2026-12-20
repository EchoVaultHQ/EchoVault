import { describe, it, expect, vi } from "vitest"
import { EventEmitter } from "node:events"

vi.mock("electron", () => ({ app: { getPath: vi.fn(() => "/unused") } }))

import { cliStatus, installCli, run } from "./cliInstall.js"

/** A spawn that answers by command line; unknown commands fail to start like a missing exe. */
function fakeSpawn(table) {
  return vi.fn((cmd, args) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.kill = vi.fn()
    const hit = table[[cmd, ...args].join(" ")]
    setImmediate(() => {
      if (!hit) return child.emit("error", Object.assign(new Error("ENOENT"), { code: "ENOENT" }))
      if (hit.out) child.stdout.emit("data", Buffer.from(hit.out))
      child.emit("close", hit.code ?? 0)
    })
    return child
  })
}
const o = (spawnFn) => ({ spawnFn, platform: "linux" })

describe("run", () => {
  it("resolves code null when the command cannot start", async () => {
    expect((await run("nope", [], { spawnFn: fakeSpawn({}) })).code).toBeNull()
  })
})

describe("cliStatus", () => {
  it("reports no installer when there is no Python", async () => {
    expect(await cliStatus(o(fakeSpawn({})))).toEqual({ installer: null, installed: false, version: null })
  })

  it("reads the version from pipx", async () => {
    const s = fakeSpawn({ "pipx --version": {}, "pipx list --short": { out: "echovault-cli 1.4.0\n" } })
    expect(await cliStatus(o(s))).toEqual({ installer: "pipx", installed: true, version: "1.4.0" })
  })

  it("falls back to pip show", async () => {
    const s = fakeSpawn({
      "python3 -m pip --version": {},
      "python3 -m pip show EchoVault-CLI": { out: "Name: EchoVault-CLI\nVersion: 1.2.3\n" },
    })
    expect(await cliStatus(o(s))).toEqual({ installer: "pip", installed: true, version: "1.2.3" })
  })

  it("says not installed when pip show fails", async () => {
    const s = fakeSpawn({ "python3 -m pip --version": {}, "python3 -m pip show EchoVault-CLI": { code: 1 } })
    expect((await cliStatus(o(s))).installed).toBe(false)
  })
})

describe("installCli", () => {
  it("fails with no_python when nothing answers", async () => {
    expect(await installCli(() => {}, o(fakeSpawn({})))).toMatchObject({ ok: false, code: "no_python" })
  })

  it("installs with pipx and streams its lines", async () => {
    const lines = []
    const s = fakeSpawn({ "pipx --version": {}, "pipx install --force EchoVault-CLI": { out: "installed package\n" } })
    expect(await installCli((l) => lines.push(l), o(s))).toEqual({ ok: true, installer: "pipx" })
    expect(lines).toEqual(["installed package"])
  })

  it("installs for the user with pip", async () => {
    const s = fakeSpawn({
      "python3 -m pip --version": {},
      "python3 -m pip install --user --upgrade EchoVault-CLI": {},
    })
    expect((await installCli(() => {}, o(s))).ok).toBe(true)
  })

  it("returns the last output line when the install fails", async () => {
    const s = fakeSpawn({ "pipx --version": {}, "pipx install --force EchoVault-CLI": { code: 1, out: "a\nno network\n" } })
    expect(await installCli(() => {}, o(s))).toEqual({ ok: false, code: "failed", message: "no network" })
  })
})
