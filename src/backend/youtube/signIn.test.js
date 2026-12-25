// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest"
import { signInWithWindow } from "./signIn.js"

vi.mock("../../logger.js", () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

function setup({ cookies = [], url = "https://music.youtube.com/" } = {}) {
  const jar = { cookies }
  const ses = {
    cookies: { get: vi.fn(async () => jar.cookies) },
    clearStorageData: vi.fn(async () => {}),
    webRequest: { onBeforeSendHeaders: vi.fn() },
    setPermissionRequestHandler: vi.fn(),
  }
  const handlers = {}
  let win
  function BrowserWindow(options) {
    win = {
      options,
      destroyed: false,
      on: (name, fn) => (handlers[name] = fn),
      isDestroyed: () => win.destroyed,
      destroy: () => (win.destroyed = true),
      loadURL: vi.fn(async () => {}),
      webContents: { getURL: () => url, setWindowOpenHandler: vi.fn() },
    }
    return win
  }
  const session = { fromPartition: vi.fn(() => ses) }
  const result = signInWithWindow({ BrowserWindow, session, pollMs: 10 })
  return { result, ses, session, handlers, jar, win: () => win }
}
const cookie = (name, domain = ".youtube.com", value = "v") => ({ name, domain, value })

afterEach(() => vi.useRealTimers())

describe("signInWithWindow", () => {
  it("resolves with the youtube.com cookies only, then clears the session", async () => {
    vi.useFakeTimers()
    const s = setup({ cookies: [cookie("SAPISID"), cookie("PREF", "music.youtube.com"), cookie("SID", ".google.com"), cookie("X", "notyoutube.com")] })
    await vi.advanceTimersByTimeAsync(10)
    expect(await s.result).toBe("SAPISID=v; PREF=v")
    expect(s.ses.clearStorageData).toHaveBeenCalled()
    expect(s.win().destroyed).toBe(true)
    // throwaway: not a persistent partition
    expect(s.session.fromPartition.mock.calls[0][0]).not.toMatch(/^persist:/)
  })

  it("lets the sign-in page open no windows and have no permissions", () => {
    const s = setup()
    const open = s.win().webContents.setWindowOpenHandler.mock.calls[0]?.[0]
    expect(open?.({ url: "https://example.com" })).toEqual({ action: "deny" })
    const answer = vi.fn()
    s.ses.setPermissionRequestHandler.mock.calls[0]?.[0](null, "media", answer)
    expect(answer).toHaveBeenCalledWith(false)
    s.handlers.closed()
  })

  it("waits while signed out, and resolves null when the window closes", async () => {
    vi.useFakeTimers()
    const s = setup({ cookies: [cookie("PREF"), cookie("SAPISID", ".youtube.com", "")] })
    let done = "pending"
    s.result.then((value) => (done = value))
    await vi.advanceTimersByTimeAsync(50)
    expect(done).toBe("pending")
    s.handlers.closed()
    expect(await s.result).toBeNull()
  })

  it("waits for the sign-in to land back on YouTube Music", async () => {
    vi.useFakeTimers()
    const s = setup({ cookies: [cookie("SAPISID")], url: "https://accounts.google.com/x" })
    let done = "pending"
    s.result.then((value) => (done = value))
    await vi.advanceTimersByTimeAsync(50)
    expect(done).toBe("pending")
    s.handlers.closed()
  })
})
