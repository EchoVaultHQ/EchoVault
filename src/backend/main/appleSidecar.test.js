import { describe, it, expect, vi } from "vitest"
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { toWslPath, buildSpawnSpec, createAppleSidecar, HELPER_STATES } from "./appleSidecar.js"

describe("appleSidecar path/spec helpers", () => {
  it("converts Windows paths to WSL DrvFs paths", () => {
    expect(toWslPath("C:\\Users\\Test\\app\\echovault-apple-helper")).toBe(
      "/mnt/c/Users/Test/app/echovault-apple-helper"
    )
    expect(toWslPath("D:/Music/helper")).toBe("/mnt/d/Music/helper")
  })

  it("builds spawn specs for linux-native and win-wsl2", () => {
    expect(buildSpawnSpec({ mode: "linux-native", binaryPath: "/opt/helper" })).toEqual({
      command: "/opt/helper",
      args: [],
    })
    expect(
      buildSpawnSpec({
        mode: "win-wsl2",
        binaryPath: "C:\\EchoVault\\apple\\echovault-apple-helper",
        distro: "Ubuntu",
      })
    ).toEqual({
      command: "wsl.exe",
      args: ["-d", "Ubuntu", "--", "/mnt/c/EchoVault/apple/echovault-apple-helper"],
    })
  })
})

describe("createAppleSidecar", () => {
  it("completes ready -> hello -> ack handshake and correlates requests", async () => {
    const proc = new EventEmitter()
    proc.stdin = new PassThrough()
    proc.stdout = new PassThrough()
    proc.stderr = new PassThrough()
    proc.kill = vi.fn(() => proc.emit("exit", 0, null))

    const sent = []
    proc.stdin.on("data", (buf) => {
      for (const line of buf.toString("utf8").split("\n").filter(Boolean)) {
        const msg = JSON.parse(line)
        sent.push(msg)
        if (msg.cmd === "hello") {
          proc.stdout.write(`${JSON.stringify({ event: "ack", id: msg.id })}\n`)
        } else if (msg.cmd === "status") {
          proc.stdout.write(`${JSON.stringify({ event: "status", id: msg.id, active: true })}\n`)
        } else if (msg.cmd === "shutdown") {
          proc.emit("exit", 0, null)
        }
      }
    })

    const sidecar = createAppleSidecar({
      mode: "linux-native",
      binaryPath: "/fake/helper",
      spawn: () => proc,
    })

    const ready = new Promise((resolve) => {
      sidecar.on("state", ({ state }) => {
        if (state === HELPER_STATES.READY) resolve()
      })
    })
    sidecar.start()
    proc.stdout.write(`${JSON.stringify({ event: "ready", protocol_version: 1 })}\n`)
    await ready

    const res = await sidecar.send("status")
    expect(res.active).toBe(true)
    await sidecar.stop()
    expect(sidecar.getState()).toBe(HELPER_STATES.STOPPED)
  })
})
