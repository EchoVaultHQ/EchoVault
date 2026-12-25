// Google refuses embedded and debugged browsers, so the listener signs in in an
// ordinary window of their own browser, on a new temporary profile: their normal
// profile is never read. The profile is deleted afterwards.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import Database from "better-sqlite3"
import log from "../../logger.js"

const URL_SIGN_IN =
  "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F"
const TIMEOUT_MS = 5 * 60_000
// Keep the temporary profile out of the OS keyring, so both launches can read it.
const STORE = ["--password-store=basic", "--use-mock-keychain"]
const READ_MS = 20_000
// On Linux and macOS the program started may be a launcher script, so the browser
// gets its own process group and the whole group is closed.
const OWN_GROUP = process.platform !== "win32"
const FIREFOX_PREFS = [
  "browser.aboutwelcome.enabled",
  "browser.shell.checkDefaultBrowser",
  "datareporting.policy.dataSubmissionEnabled",
]
  .map((name) => `user_pref("${name}", false);`)
  .join("\n")

const ofYouTube = ({ domain }) => /(^|\.)youtube\.com$/.test(domain)

/** The Cookie header, once the cookies hold a signed-in YouTube session. */
function headerOf(cookies) {
  const own = cookies.filter((c) => ofYouTube(c) && c.value)
  return own.some((c) => c.name === "SAPISID") ? own.map((c) => `${c.name}=${c.value}`).join("; ") : null
}

// Talks to Chromium over its private pipe (fd 3 in, fd 4 out): no network port
// that another program could connect to.
function devtools(child) {
  const [, , , input, output] = child.stdio
  const waiting = new Map()
  let buffer = ""
  let next = 0
  input.on("error", () => {})
  output.on("error", () => {})
  output.on("data", (data) => {
    const parts = (buffer + data).split("\0")
    buffer = parts.pop()
    for (const part of parts) {
      const { id, result } = JSON.parse(part)
      waiting.get(id)?.(result)
      waiting.delete(id)
    }
  })
  return (method) =>
    new Promise((resolve) => {
      waiting.set(++next, resolve)
      input.write(`${JSON.stringify({ id: next, method })}\0`)
    })
}

// Browsers keep their cookie database locked, so a copy is read.
function query(dir, source, sql) {
  if (!fs.existsSync(source)) return null
  const copy = path.join(dir, "cookies-read.sqlite")
  for (const suffix of ["", "-wal", "-journal"]) {
    fs.rmSync(copy + suffix, { force: true })
    if (fs.existsSync(source + suffix)) fs.copyFileSync(source + suffix, copy + suffix)
  }
  const db = new Database(copy)
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

const firefoxCookies = (dir) => async () =>
  headerOf(query(dir, path.join(dir, "cookies.sqlite"), "SELECT name, value, host AS domain FROM moz_cookies") ?? [])

// Chromium encrypts the values but not the names: enough to know it happened.
function chromiumSignedIn(dir) {
  const source = ["Network/Cookies", "Cookies"].map((file) => path.join(dir, "Default", file)).find((file) => fs.existsSync(file))
  const rows = source && query(dir, source, "SELECT name, host_key AS domain FROM cookies WHERE name = 'SAPISID'")
  return Boolean(rows?.some(ofYouTube))
}

// The session file records a page within seconds; cookies follow up to half a
// minute later. The sign-in page names the stop as "continue=…", which is not it.
const LANDED = /(?<!continue=)https:\/\/music\.youtube\.com\//
function chromiumLanded(dir) {
  const sessions = path.join(dir, "Default", "Sessions")
  if (!fs.existsSync(sessions)) return false
  return fs.readdirSync(sessions).some((file) => LANDED.test(fs.readFileSync(path.join(sessions, file), "latin1")))
}

// Chromium's own process id, from the lock it keeps in its profile.
function browserPid(dir) {
  try {
    return Number(fs.readlinkSync(path.join(dir, "SingletonLock")).split("-").pop()) || 0
  } catch {
    return 0
  }
}

// Signalling the whole group would stop the network process before the cookies
// are saved, so the browser is asked to quit first.
async function quit(dir) {
  const pid = browserPid(dir)
  if (pid <= 1) return
  try {
    process.kill(pid, "SIGTERM")
    for (let waited = 0; waited < 5000; waited += 100) {
      await sleep(100)
      process.kill(pid, 0)
    }
  } catch {
    // gone
  }
}

// Reopens the profile out of sight and asks for the decrypted cookies.
async function chromiumCookies(browser, dir, spawn) {
  const args = [`--user-data-dir=${dir}`, "--headless=new", "--remote-debugging-pipe", "--no-first-run", ...STORE, "about:blank"]
  const child = spawn(browser.command, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: OWN_GROUP })
  let timer
  try {
    const reply = await Promise.race([
      devtools(child)("Storage.getCookies"),
      new Promise((_, reject) => {
        child.on("error", reject)
        child.on("exit", () => reject(new Error("the browser closed")))
        timer = setTimeout(() => reject(new Error("the browser did not answer")), READ_MS)
      }),
    ])
    return headerOf(reply?.cookies ?? [])
  } finally {
    clearTimeout(timer)
    await close(child)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function close(child) {
  if (OWN_GROUP && child.pid) {
    try {
      // Also after the launcher has exited: the browser may still be running.
      process.kill(-child.pid, "SIGTERM")
      for (let waited = 0; waited < 3000; waited += 100) {
        await sleep(100)
        process.kill(-child.pid, 0) // throws once the whole group is gone
      }
    } catch {
      // gone
    }
    return
  }
  if (child.exitCode != null || child.hasExited) return
  const gone = new Promise((resolve) => {
    child.once("exit", resolve)
    setTimeout(resolve, 3000).unref?.()
  })
  child.kill()
  await gone
}

function launch(browser, dir, spawn) {
  if (browser.family === "firefox") {
    fs.writeFileSync(path.join(dir, "user.js"), FIREFOX_PREFS)
    const read = firefoxCookies(dir)
    return {
      child: spawn(browser.command, ["-no-remote", "-profile", dir, URL_SIGN_IN], { stdio: "ignore", detached: OWN_GROUP }),
      signedIn: async () => Boolean(await read()),
      read,
    }
  }
  const args = [`--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", ...STORE, URL_SIGN_IN]
  return {
    child: spawn(browser.command, args, { stdio: "ignore", detached: OWN_GROUP }),
    // Windows cannot be asked to quit this way, so there the cookie file is awaited.
    signedIn: async () => chromiumSignedIn(dir) || (OWN_GROUP && chromiumLanded(dir)),
    read: async () => (chromiumSignedIn(dir) ? chromiumCookies(browser, dir, spawn) : null),
  }
}

/**
 * Opens Google's sign-in page in the listener's browser and resolves with the
 * account's youtube.com Cookie header, or null if the browser was closed.
 */
export function signInWithBrowser({ browser, spawn, pollMs = 1000, settleMs = 1500, timeoutMs = TIMEOUT_MS }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-signin-"))
  return new Promise((resolve) => {
    let started
    let timer
    let finishing = false

    // Closes the window and, unless given up, reads what it left behind.
    const finish = async ({ read = true } = {}) => {
      if (finishing) return
      finishing = true
      clearTimeout(timer)
      clearTimeout(deadline)
      let cookie = null
      try {
        if (started) {
          if (OWN_GROUP) await quit(dir)
          await close(started.child)
        }
        if (started && read) cookie = await started.read()
      } catch (err) {
        log.warn("youtube :: reading the sign-in failed ::", err.message)
      }
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch (err) {
        log.warn("youtube :: could not remove the sign-in profile ::", err.message)
      }
      resolve(cookie)
    }
    const deadline = setTimeout(() => finish({ read: false }), timeoutMs)

    try {
      started = launch(browser, dir, spawn)
    } catch (err) {
      log.warn("youtube :: the browser did not start ::", err.message)
      return void finish({ read: false })
    }
    started.child.on("exit", () => {
      started.child.hasExited = true
      finish()
    })
    started.child.on("error", (err) => {
      started.child.hasExited = true
      log.warn("youtube :: the browser did not start ::", err.message)
      finish({ read: false })
    })
    const poll = async () => {
      const done = await started.signedIn().catch((err) => log.warn("youtube :: sign-in check failed ::", err.message))
      if (finishing) return
      // a moment for the rest of the cookies to be written
      timer = setTimeout(done ? () => finish() : poll, done ? settleMs : pollMs)
    }
    timer = setTimeout(poll, pollMs)
  })
}
