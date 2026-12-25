// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import Database from "better-sqlite3"
import { signInWithBrowser } from "./signIn.js"

vi.mock("../../logger.js", () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const cookie = (name, domain = ".youtube.com", value = "v") => ({ name, domain, value })

// What Chromium keeps in its profile: names in the clear, values encrypted.
function writeChromiumCookies(dir, names, host = ".youtube.com") {
  fs.mkdirSync(path.join(dir, "Default", "Network"), { recursive: true })
  const db = new Database(path.join(dir, "Default", "Network", "Cookies"))
  db.exec("CREATE TABLE IF NOT EXISTS cookies (host_key TEXT, name TEXT, value TEXT)")
  for (const name of names) db.prepare("INSERT INTO cookies VALUES (?, ?, '')").run(host, name)
  db.close()
}

// A stand-in browser. Started with a debugging pipe it answers on fd 3/4;
// otherwise it is the window the listener sees.
function fakeBrowser({ cookies = [], onWindow } = {}) {
  const state = { windows: [], readers: [] }
  const spawn = vi.fn((command, args) => {
    const child = new EventEmitter()
    const toBrowser = new PassThrough()
    const fromBrowser = new PassThrough()
    child.stdio = [null, null, null, toBrowser, fromBrowser]
    child.kill = vi.fn(() => queueMicrotask(() => child.emit("exit", 0)))
    toBrowser.on("data", (data) => {
      for (const text of String(data).split("\0").filter(Boolean)) {
        const { id } = JSON.parse(text)
        fromBrowser.write(`${JSON.stringify({ id, result: { cookies } })}\0`)
      }
    })
    const dir = args.find((a) => a.startsWith("--user-data-dir="))?.slice(16) ?? args[args.indexOf("-profile") + 1]
    const started = { child, args, dir }
    if (args.includes("--remote-debugging-pipe")) state.readers.push(started)
    else {
      state.windows.push(started)
      onWindow?.(started)
    }
    state.dir = dir
    return child
  })
  return { spawn, state }
}
const chromium = { family: "chromium", command: "/usr/bin/chromium" }
const run = (fake, over = {}) => signInWithBrowser({ browser: chromium, spawn: fake.spawn, pollMs: 5, settleMs: 0, ...over })
const signedIn = [cookie("SAPISID"), cookie("PREF", "music.youtube.com"), cookie("SID", ".google.com"), cookie("X", "notyoutube.com")]
const later = (fn) => setTimeout(fn, 20)

describe("signInWithBrowser with a Chromium browser", () => {
  it("returns the youtube.com cookies, then closes the browser and removes the profile", async () => {
    const fake = fakeBrowser({ cookies: signedIn, onWindow: ({ dir }) => later(() => writeChromiumCookies(dir, ["SAPISID"])) })
    expect(await run(fake)).toBe("SAPISID=v; PREF=v")
    expect(fake.state.windows[0].child.kill).toHaveBeenCalled()
    expect(fake.state.readers[0].child.kill).toHaveBeenCalled()
    expect(fs.existsSync(fake.state.dir)).toBe(false)
  })

  // Google refuses a browser that is being debugged or automated.
  it("shows an ordinary window, and reads the cookies afterwards out of sight", async () => {
    const fake = fakeBrowser({ cookies: signedIn, onWindow: ({ dir }) => writeChromiumCookies(dir, ["SAPISID"]) })
    await run(fake)
    const [visible] = fake.state.windows
    const [reader] = fake.state.readers
    expect(visible.args.join(" ")).not.toMatch(/remote-debugging|headless|automation/)
    expect(visible.dir.startsWith(os.tmpdir())).toBe(true)
    expect(reader.args).toContain("--headless=new")
    expect(reader.args.join(" ")).not.toContain("--remote-debugging-port")
    expect(reader.dir).toBe(visible.dir)
  })

  it("keeps waiting while the listener is not signed in", async () => {
    const fake = fakeBrowser({ cookies: signedIn, onWindow: ({ dir }) => writeChromiumCookies(dir, ["SAPISID"], ".google.com") })
    let done = "pending"
    const result = run(fake).then((value) => (done = value))
    await new Promise((r) => setTimeout(r, 40))
    expect(done).toBe("pending")
    writeChromiumCookies(fake.state.dir, ["SAPISID"])
    expect(await result).toBe("SAPISID=v; PREF=v")
  })

  it("still signs in when the listener closes the window first", async () => {
    const fake = fakeBrowser({
      cookies: signedIn,
      onWindow: ({ dir, child }) => later(() => { writeChromiumCookies(dir, ["SAPISID"]); child.emit("exit", 0) }),
    })
    expect(await run(fake, { pollMs: 10_000 })).toBe("SAPISID=v; PREF=v")
  })

  it("resolves null when closed without signing in, or nobody finishes", async () => {
    const closed = fakeBrowser({ onWindow: ({ child }) => later(() => child.emit("exit", 0)) })
    expect(await run(closed)).toBeNull()
    expect(closed.state.readers).toHaveLength(0)
    const idle = fakeBrowser()
    expect(await run(idle, { timeoutMs: 30 })).toBeNull()
    expect(idle.state.windows[0].child.kill).toHaveBeenCalled()
  })

  // Linux launchers are scripts: the browser is another process in the same group.
  it.skipIf(process.platform === "win32")("closes the whole browser, not only its launcher", async () => {
    const fake = fakeBrowser({ cookies: signedIn, onWindow: ({ dir, child }) => { child.pid = 4242; later(() => writeChromiumCookies(dir, ["SAPISID"])) } })
    let alive = true
    const kill = vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
      if (!alive) throw new Error("ESRCH")
      if (signal === "SIGTERM") alive = false
      return true
    })
    await run(fake)
    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM")
    expect(fake.spawn.mock.calls[0][2].detached).toBe(true)
    kill.mockRestore()
  })

  it.skipIf(process.platform === "win32")("closes the browser even when its launcher exits first", async () => {
    const fake = fakeBrowser({ onWindow: ({ child }) => { child.pid = 4343; later(() => child.emit("exit", 0)) } })
    let alive = true
    const kill = vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
      if (!alive) throw new Error("ESRCH")
      if (signal === "SIGTERM") alive = false
      return true
    })
    expect(await run(fake, { pollMs: 10_000 })).toBeNull()
    expect(kill).toHaveBeenCalledWith(-4343, "SIGTERM")
    kill.mockRestore()
  })

  // Cookies reach the disk up to half a minute late; the session file within seconds.
  const writeSession = (dir, text) => {
    fs.mkdirSync(path.join(dir, "Default", "Sessions"), { recursive: true })
    fs.writeFileSync(path.join(dir, "Default", "Sessions", "Session_1"), `\x00\x1a${text}\x00`)
  }

  it.skipIf(process.platform === "win32")("does not wait for the cookie file once YouTube Music is reached", async () => {
    const fake = fakeBrowser({
      cookies: signedIn,
      onWindow: ({ dir, child }) => {
        child.pid = 4444
        fs.symlinkSync("host-name-5555", path.join(dir, "SingletonLock"))
        later(() => writeSession(dir, "https://music.youtube.com/"))
      },
    })
    const alive = new Set([5555, -4444])
    const kill = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (!alive.has(pid)) throw new Error("ESRCH")
      if (signal === "SIGTERM") {
        writeChromiumCookies(fake.state.dir, ["SAPISID"]) // saved on the way out
        alive.clear()
      }
      return true
    })
    expect(await run(fake)).toBe("SAPISID=v; PREF=v")
    // the browser itself is asked to quit, so that it saves its cookies first
    expect(kill.mock.calls[0]).toEqual([5555, "SIGTERM"])
    kill.mockRestore()
  })

  it("is not fooled by the sign-in page naming YouTube Music as the next stop", async () => {
    const fake = fakeBrowser({
      cookies: signedIn,
      onWindow: ({ dir }) => writeSession(dir, "https://accounts.google.com/v3?continue=https://music.youtube.com/&x=1"),
    })
    expect(await run(fake, { timeoutMs: 60 })).toBeNull()
    expect(fake.state.readers).toHaveLength(0)
  })

  it("resolves null when the browser cannot be started", async () => {
    const fake = fakeBrowser({ onWindow: ({ child }) => later(() => child.emit("error", new Error("ENOENT"))) })
    expect(await run(fake)).toBeNull()
  })
})

describe("signInWithBrowser with a Firefox browser", () => {
  it("reads the cookies from the new profile's database", async () => {
    const fake = fakeBrowser({
      onWindow: ({ dir }) => {
        const db = new Database(path.join(dir, "cookies.sqlite"))
        db.pragma("journal_mode = WAL")
        db.exec("CREATE TABLE moz_cookies (name TEXT, value TEXT, host TEXT)")
        const add = db.prepare("INSERT INTO moz_cookies VALUES (?, ?, ?)")
        add.run("SAPISID", "v", ".youtube.com")
        add.run("SID", "v", ".google.com")
      },
    })
    expect(await run(fake, { browser: { family: "firefox", command: "/usr/bin/firefox" } })).toBe("SAPISID=v")
    expect(fake.state.windows[0].args).toContain("-no-remote")
    expect(fs.existsSync(fake.state.dir)).toBe(false)
  })
})
