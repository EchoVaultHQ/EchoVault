import { EventEmitter } from "node:events"
import { describe, expect, it, vi } from "vitest"
import { signInWithWindow } from "./appleSignIn.js"

// `reads` is what each cookie poll finds; the last entry repeats.
function fakes(reads) {
  const windows = []
  class FakeWindow extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      this.loadURL = vi.fn(async () => {})
      this.destroyed = false
      windows.push(this)
    }
    isDestroyed() {
      return this.destroyed
    }
    destroy() {
      this.destroyed = true
      this.emit("closed")
    }
  }
  let call = 0
  const ses = {
    cookies: { get: vi.fn(async () => reads[Math.min(call++, reads.length - 1)]) },
    clearStorageData: vi.fn(async () => {}),
  }
  const session = { fromPartition: vi.fn(() => ses) }
  return { BrowserWindow: FakeWindow, session, ses, windows, pollMs: 1 }
}

const cookie = (value, domain = ".apple.com") => ({ name: "media-user-token", value, domain })

describe("signInWithWindow", () => {
  it("ignores the empty cookie a signed-out page sets", async () => {
    const deps = fakes([[cookie("")], [cookie("AbCd==")]])
    await expect(signInWithWindow(deps)).resolves.toBe("AbCd==")
    expect(deps.windows[0].destroyed).toBe(true)
    expect(deps.ses.clearStorageData).toHaveBeenCalled()
  })

  it("hides passkeys everywhere but Windows", async () => {
    for (const [platform, hidden] of [["darwin", true], ["linux", true], ["win32", false]]) {
      const deps = fakes([[cookie("AbCd==")]])
      await signInWithWindow({ ...deps, platform })
      expect(Boolean(deps.windows[0].options.webPreferences.preload)).toBe(hidden)
    }
  })

  it("resolves null when the window is closed", async () => {
    const deps = fakes([[]])
    const result = signInWithWindow(deps)
    deps.windows[0].destroy()
    await expect(result).resolves.toBeNull()
    expect(deps.ses.clearStorageData).toHaveBeenCalled()
  })

  it("ignores a media-user-token cookie from a non-apple.com domain", async () => {
    const deps = fakes([[cookie("evil", ".notapple.com")], [cookie("good", "music.apple.com")]])
    await expect(signInWithWindow(deps)).resolves.toBe("good")
  })

  it("opens Apple's page sandboxed, in a throwaway partition", async () => {
    const deps = fakes([[cookie("x")]])
    await signInWithWindow({ ...deps, platform: "win32" })
    expect(deps.session.fromPartition).toHaveBeenCalledWith("apple-signin")
    expect(deps.windows[0].loadURL).toHaveBeenCalledWith("https://music.apple.com/login")
    expect(deps.windows[0].options.webPreferences).toEqual({ session: deps.ses, sandbox: true })
  })
})
