import { describe, it, expect } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { replaceableBundle, swapBundle } from "./updateInstall.js"

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ev-update-"))

describe("replaceableBundle", () => {
  it("finds the .app around the executable", () => {
    const bundle = path.join(tmp(), "EchoVault.app")
    expect(replaceableBundle(`${bundle}/Contents/MacOS/echovault`)).toBe(bundle)
  })

  it("refuses the disk image, translocation and unwritable folders", () => {
    for (const dir of ["/Volumes/EchoVault", "/private/var/x/AppTranslocation/y/d", "/nonexistent"]) {
      expect(replaceableBundle(`${dir}/EchoVault.app/Contents/MacOS/echovault`)).toBeNull()
    }
  })
})

describe("swapBundle", () => {
  it("puts the new app in place and keeps the old one", () => {
    const app = path.join(tmp(), "EchoVault.app")
    fs.mkdirSync(app)
    fs.writeFileSync(`${app}/v`, "old")
    fs.mkdirSync(`${app}.update`)
    fs.writeFileSync(`${app}.update/v`, "new")
    swapBundle(app, `${app}.update`)
    expect(fs.readFileSync(`${app}/v`, "utf8")).toBe("new")
    expect(fs.readFileSync(`${app}.old/v`, "utf8")).toBe("old")
  })

  it("keeps the current app when the new one is missing", () => {
    const app = path.join(tmp(), "EchoVault.app")
    fs.mkdirSync(app)
    expect(() => swapBundle(app, `${app}.update`)).toThrow()
    expect(fs.existsSync(app)).toBe(true)
  })
})
