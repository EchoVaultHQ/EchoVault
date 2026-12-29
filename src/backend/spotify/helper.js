// Talks to the Spotify helper (spotify/src/main.rs): one JSON object per line.
import { spawn as nodeSpawn } from "node:child_process"
import { createInterface } from "node:readline"

// signing in waits for the listener to finish in the browser
const TIMEOUT_MS = { signIn: 5 * 60_000, default: 30_000 }
// librespot quits the process for accounts without Premium
const FREE = /does not support "free" accounts/

export function createHelper({ command, args, onEvent, log, spawn = nodeSpawn }) {
  let child = null
  let nextId = 0
  const pending = new Map()

  function settle(id, reply) {
    const waiting = pending.get(id)
    if (!waiting) return
    pending.delete(id)
    clearTimeout(waiting.timer)
    waiting.resolve(reply)
  }

  function start() {
    const file = command()
    if (!file) return null
    const started = spawn(file, args(), { stdio: ["pipe", "pipe", "pipe"] })
    let free = false
    createInterface({ input: started.stdout }).on("line", (line) => {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      if (message.event) onEvent(message)
      else settle(message.id, message.ok ? { ok: true, data: message.data } : { ok: false, error: message.error })
    })
    createInterface({ input: started.stderr }).on("line", (line) => {
      free ||= FREE.test(line)
      log?.warn(`spotify :: ${line}`)
    })
    const ended = (reason) => {
      if (child !== started) return
      child = null
      for (const id of [...pending.keys()]) settle(id, { ok: false, error: free ? "premium" : reason })
      onEvent({ event: "gone" })
    }
    started.on("error", () => ended("unavailable"))
    started.on("close", () => ended("unavailable"))
    started.stdin.on("error", () => {}) // "close" reports it
    return started
  }

  return {
    call(cmd, arg) {
      child ??= start()
      if (!child) return Promise.resolve({ ok: false, error: "unavailable" })
      const id = ++nextId
      return new Promise((resolve) => {
        const timer = setTimeout(() => settle(id, { ok: false, error: "timeout" }), TIMEOUT_MS[cmd] ?? TIMEOUT_MS.default)
        pending.set(id, { resolve, timer })
        child.stdin.write(`${JSON.stringify({ id, cmd, arg })}\n`)
      })
    },
    stop() {
      child?.kill()
    },
  }
}
