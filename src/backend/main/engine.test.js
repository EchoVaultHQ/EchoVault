import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import path from "node:path"
import { EventEmitter } from "node:events"

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock("node:child_process", () => ({ spawn: spawnMock, default: { spawn: spawnMock } }))
vi.mock("../../logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import log from "../../logger.js"
import {
  createEngine,
  resolveEnginePath,
  startEngine,
  stopEngine,
  getEngine,
  EngineError,
  STATES,
  PROTOCOL_VERSION,
} from "./engine.js"

/** A stand-in for the engine process. By default it answers `hello` the way the real one does. */
function fakeChild({ answerHello = true } = {}) {
  const child = new EventEmitter()
  child.pid = 4242
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.written = []
  child.stdin = new EventEmitter()
  child.stdin.destroyed = false
  child.stdin.writable = true
  child.stdin.write = vi.fn((line) => {
    const msg = JSON.parse(line)
    child.written.push(msg)
    if (answerHello && msg.cmd === "hello") child.say({ event: "ack", id: msg.id })
    child.onWrite?.(msg)
  })
  child.stdin.end = vi.fn(() => {
    child.stdin.writable = false
  })
  child.kill = vi.fn(() => child.exit(null, "SIGTERM"))
  child.say = (obj) => child.stdout.emit("data", Buffer.from(`${JSON.stringify(obj)}\n`))
  child.ready = (over = {}) =>
    child.say({ event: "ready", protocol_version: PROTOCOL_VERSION, engine_version: "0.1.0-alpha.2", ...over })
  child.exit = (code = 1, signal = null) => child.emit("exit", code, signal)
  return child
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

let children
function nextChild(opts) {
  const child = fakeChild(opts)
  children.push(child)
  return child
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  children = []
  spawnMock.mockImplementation(() => children.at(-1) ?? nextChild())
})

afterEach(() => {
  vi.useRealTimers()
})

/** Engine with a fresh fake child for every spawn. */
function setup(timing) {
  spawnMock.mockImplementation(() => nextChild())
  return createEngine({ binaryPath: "engine-bin", args: ["--null-output"], spawn: spawnMock, timing })
}

/** Start the engine and complete the handshake on the child it spawned. */
async function startReady(engine) {
  const started = engine.start()
  await tick()
  children.at(-1).ready()
  await tick()
  await started
  return children.at(-1)
}

/** Let a restart attempt run: wait out the backoff, then answer the handshake. */
async function restartWith(delayMs) {
  const before = children.length
  await tick(delayMs)
  expect(children.length).toBe(before + 1)
  const child = children.at(-1)
  child.ready()
  await tick()
  return child
}

describe("resolveEnginePath", () => {
  const name = "echovault-engine"
  it("prefers ECHOVAULT_ENGINE_PATH when the file exists", () => {
    const got = resolveEnginePath({
      env: { ECHOVAULT_ENGINE_PATH: "/dev/engine" },
      resourcesPath: "/res",
      binaryName: name,
      exists: () => true,
    })
    expect(got).toBe("/dev/engine")
  })

  it("falls back to the packaged binary when the override is missing", () => {
    const packaged = path.join("/res", "engine", name)
    const got = resolveEnginePath({
      env: { ECHOVAULT_ENGINE_PATH: "/nope" },
      resourcesPath: "/res",
      binaryName: name,
      exists: (p) => p === packaged,
    })
    expect(got).toBe(packaged)
    expect(log.warn).toHaveBeenCalled()
  })

  it("finds the packaged binary with no override", () => {
    const packaged = path.join("/res", "engine", name)
    expect(resolveEnginePath({ env: {}, resourcesPath: "/res", binaryName: name, exists: (p) => p === packaged })).toBe(
      packaged,
    )
  })

  it("returns null when there is no binary", () => {
    expect(resolveEnginePath({ env: {}, resourcesPath: "/res", binaryName: name, exists: () => false })).toBeNull()
    expect(resolveEnginePath({ env: {}, resourcesPath: undefined, binaryName: name, exists: () => true })).toBeNull()
  })
})

describe("start and handshake", () => {
  it("spawns the binary with piped streams and the given flags", async () => {
    const engine = setup()
    await startReady(engine)
    expect(spawnMock).toHaveBeenCalledWith(
      "engine-bin",
      ["--null-output"],
      expect.objectContaining({ stdio: ["pipe", "pipe", "pipe"], windowsHide: true }),
    )
  })

  it("sends hello with the protocol version only after the engine says ready", async () => {
    const engine = setup()
    const started = engine.start()
    await tick()
    const child = children.at(-1)
    expect(child.written).toEqual([])
    expect(engine.state).toBe(STATES.STARTING)

    child.ready()
    await tick()
    await started
    expect(child.written).toEqual([{ id: expect.any(Number), cmd: "hello", protocol_version: PROTOCOL_VERSION }])
    expect(engine.state).toBe(STATES.READY)
    expect(engine.engineVersion).toBe("0.1.0-alpha.2")
  })

  it("emits state changes", async () => {
    const engine = setup()
    const seen = []
    engine.on("state", ({ state }) => seen.push(state))
    await startReady(engine)
    expect(seen).toEqual([STATES.STARTING, STATES.READY])
  })

  it("refuses to start twice", async () => {
    const engine = setup()
    await startReady(engine)
    await expect(engine.start()).rejects.toMatchObject({ code: "already_started" })
  })

  it("rejects without a binary", async () => {
    const engine = createEngine({ binaryPath: null, spawn: spawnMock })
    await expect(engine.start()).rejects.toMatchObject({ code: "not_found" })
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it("fails fast when the process cannot be spawned", async () => {
    const engine = setup()
    const started = engine.start()
    const assertion = expect(started).rejects.toBeInstanceOf(EngineError)
    await tick()
    children.at(-1).emit("error", new Error("spawn ENOENT"))
    await assertion
    expect(engine.state).toBe(STATES.FAILED)
    await tick(60000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it("fails when spawn itself throws", async () => {
    const engine = createEngine({
      binaryPath: "x",
      spawn: () => {
        throw new Error("boom")
      },
    })
    await expect(engine.start()).rejects.toMatchObject({ code: "spawn_failed" })
    expect(engine.state).toBe(STATES.FAILED)
  })

  it("fails and kills the process when the handshake never finishes", async () => {
    const engine = setup({ startTimeoutMs: 5000 })
    const started = engine.start()
    const assertion = expect(started).rejects.toMatchObject({ code: "start_timeout" })
    await tick(5000)
    await assertion
    expect(children[0].kill).toHaveBeenCalled()
    expect(engine.state).toBe(STATES.FAILED)
    // The kill is not a crash: nothing restarts.
    await tick(60000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it("fails when the engine exits during startup, without restarting", async () => {
    const engine = setup()
    const started = engine.start()
    const assertion = expect(started).rejects.toMatchObject({ code: "engine_exited" })
    await tick()
    children.at(-1).exit(1)
    await assertion
    expect(engine.state).toBe(STATES.FAILED)
    await tick(60000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it("can be started again after a failure", async () => {
    const engine = setup()
    const first = engine.start()
    const assertion = expect(first).rejects.toBeDefined()
    await tick()
    children.at(-1).exit(1)
    await assertion
    await startReady(engine)
    expect(engine.state).toBe(STATES.READY)
  })
})

describe("protocol mismatch", () => {
  it("is unavailable when ready announces another version", async () => {
    const engine = setup()
    const started = engine.start()
    const assertion = expect(started).rejects.toMatchObject({ code: "protocol_mismatch" })
    await tick()
    children.at(-1).ready({ protocol_version: PROTOCOL_VERSION + 1 })
    await assertion
    expect(engine.state).toBe(STATES.UNAVAILABLE)
    expect(children[0].kill).toHaveBeenCalled()
    expect(children[0].written).toEqual([])
  })

  it("is unavailable when hello is answered with protocol_mismatch", async () => {
    const engine = setup()
    const started = engine.start()
    const assertion = expect(started).rejects.toMatchObject({ code: "protocol_mismatch" })
    await tick()
    const child = children.at(-1)
    child.onWrite = (msg) => child.say({ event: "error", id: msg.id, code: "protocol_mismatch", message: "no" })
    child.stdin.write.mockImplementationOnce((line) => {
      const msg = JSON.parse(line)
      child.written.push(msg)
      child.say({ event: "error", id: msg.id, code: "protocol_mismatch", message: "no" })
    })
    child.ready()
    await assertion
    expect(engine.state).toBe(STATES.UNAVAILABLE)
    await tick(60000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })
})

describe("reading the engine's output", () => {
  it("handles lines split across chunks, CRLF and blank lines", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const seen = []
    engine.on("event", (e) => seen.push(e))

    const line = JSON.stringify({ event: "position", position_ms: 1500, duration_ms: 9000 })
    child.stdout.emit("data", Buffer.from(line.slice(0, 10)))
    expect(seen).toEqual([])
    child.stdout.emit("data", Buffer.from(`${line.slice(10)}\r\n\n${JSON.stringify({ event: "ended" })}\n`))
    expect(seen).toEqual([{ event: "position", position_ms: 1500, duration_ms: 9000 }, { event: "ended" }])
  })

  it("ignores lines that are not JSON, and keeps going", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const seen = []
    engine.on("event", (e) => seen.push(e))
    child.stdout.emit("data", Buffer.from("not json at all\n"))
    child.say({ event: "ended" })
    expect(seen).toEqual([{ event: "ended" }])
    expect(log.warn).toHaveBeenCalled()
  })

  it("passes unknown events on instead of dropping them", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const seen = []
    engine.on("event", (e) => seen.push(e))
    child.say({ event: "output_info", sample_rate: 96000 })
    expect(seen).toEqual([{ event: "output_info", sample_rate: 96000 }])
  })

  it("forwards stderr to the log, without doubling the prefix", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.stderr.emit("data", Buffer.from("engine :: device runs 48000 Hz\nplain line\npart"))
    child.stderr.emit("data", Buffer.from("ial\n"))
    const lines = log.info.mock.calls.map((c) => c[0])
    expect(lines).toContain("engine :: device runs 48000 Hz")
    expect(lines).toContain("engine :: plain line")
    expect(lines).toContain("engine :: partial")
  })
})

describe("requests", () => {
  it("resolves with the ack that carries the request id", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.onWrite = (msg) => child.say({ event: "ack", id: msg.id })
    const ack = await engine.request("play")
    expect(ack.event).toBe("ack")
    const sent = child.written.at(-1)
    expect(sent).toMatchObject({ cmd: "play" })
    expect(ack.id).toBe(sent.id)
  })

  it("sends the command's fields", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.onWrite = (msg) => child.say({ event: "ack", id: msg.id })
    await engine.request("seek", { position_ms: 2500 })
    expect(child.written.at(-1)).toMatchObject({ cmd: "seek", position_ms: 2500 })
  })

  it("rejects with the engine's error code", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.onWrite = (msg) =>
      child.say({ event: "error", id: msg.id, code: "file_not_found", message: "no such file" })
    await expect(engine.request("load", { path: "/x.flac" })).rejects.toMatchObject({
      code: "file_not_found",
      message: "no such file",
    })
  })

  it("matches replies to requests by id when several are in flight", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const a = engine.request("play")
    const b = engine.request("pause")
    const [ra, rb] = child.written.slice(-2)
    child.say({ event: "ack", id: rb.id })
    child.say({ event: "ack", id: ra.id })
    expect((await a).id).toBe(ra.id)
    expect((await b).id).toBe(rb.id)
  })

  it("resolves list_devices with the id-less devices event", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const devices = [{ id: "wasapi:1", name: "Speakers", is_default: true }]
    child.onWrite = (msg) => msg.cmd === "list_devices" && child.say({ event: "devices", devices })
    const reply = await engine.request("list_devices", {}, { reply: "devices" })
    expect(reply.devices).toEqual(devices)
  })

  it("does not treat replies as notifications", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const seen = []
    engine.on("event", (e) => seen.push(e))
    child.onWrite = (msg) => child.say({ event: "ack", id: msg.id })
    await engine.request("play")
    expect(seen).toEqual([])
  })

  it("times out", async () => {
    const engine = setup({ requestTimeoutMs: 1000 })
    await startReady(engine)
    const p = engine.request("play")
    const assertion = expect(p).rejects.toMatchObject({ code: "timeout" })
    await tick(1000)
    await assertion
  })

  it("rejects when the engine is not running", async () => {
    const engine = setup()
    await expect(engine.request("play")).rejects.toMatchObject({ code: "not_running" })
  })

  it("rejects if stdin is already closed", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.stdin.destroyed = true
    await expect(engine.request("play")).rejects.toMatchObject({ code: "not_running" })
  })
})

describe("crashes and restarts", () => {
  it("rejects in-flight requests, tells listeners, then restarts after 500 ms", async () => {
    const engine = setup()
    const first = await startReady(engine)
    const states = []
    const crashes = []
    engine.on("state", ({ state }) => states.push(state))
    engine.on("crashed", (c) => crashes.push(c))

    const inflight = engine.request("play")
    const assertion = expect(inflight).rejects.toMatchObject({ code: "engine_exited" })
    first.exit(139, null)
    await assertion
    expect(crashes).toEqual([{ code: 139, signal: null }])
    expect(engine.state).toBe(STATES.RESTARTING)
    await expect(engine.request("play")).rejects.toMatchObject({ code: "not_running" })

    await restartWith(500)
    expect(engine.state).toBe(STATES.READY)
    expect(states).toEqual([STATES.RESTARTING, STATES.READY])
    expect(spawnMock).toHaveBeenCalledTimes(2)
  })

  it("backs off further after each crash", async () => {
    const engine = setup()
    const first = await startReady(engine)
    first.exit(1)
    // Each restart dies before it can finish the handshake.
    for (const delay of [500, 1000, 2000, 4000]) {
      const before = children.length
      await tick(delay - 1)
      expect(children.length).toBe(before)
      await tick(1)
      expect(children.length).toBe(before + 1)
      children.at(-1).exit(1)
      await tick()
    }
  })

  it("gives up after too many crashes in a row", async () => {
    const engine = setup({ maxRestarts: 3, backoffMs: [10] })
    const first = await startReady(engine)
    first.exit(1)
    for (let i = 0; i < 3; i++) {
      await tick(10)
      children.at(-1).exit(1)
      await tick()
    }
    expect(engine.state).toBe(STATES.FAILED)
    const spawns = spawnMock.mock.calls.length
    await tick(600000)
    expect(spawnMock).toHaveBeenCalledTimes(spawns)
  })

  it("forgets earlier crashes after a long stable run", async () => {
    const engine = setup({ stableAfterMs: 30000 })
    const first = await startReady(engine)
    first.exit(1)
    const second = await restartWith(500)
    // Crash again at once: the delay doubles.
    second.exit(1)
    const third = await restartWith(1000)
    // A long healthy run, then a crash: back to the first delay.
    await tick(30000)
    third.exit(1)
    await restartWith(500)
    expect(engine.state).toBe(STATES.READY)
  })

  it("stays unavailable if the restarted engine speaks another protocol", async () => {
    const engine = setup()
    const first = await startReady(engine)
    first.exit(1)
    await tick(500)
    children.at(-1).ready({ protocol_version: 99 })
    await tick()
    expect(engine.state).toBe(STATES.UNAVAILABLE)
    await tick(600000)
    expect(spawnMock).toHaveBeenCalledTimes(2)
  })

  it("restarts again if a restarted engine hangs in the handshake", async () => {
    const engine = setup({ startTimeoutMs: 5000 })
    const first = await startReady(engine)
    first.exit(1)
    await tick(500) // restart 1 spawns and never says ready
    await tick(5000) // handshake times out, process killed
    expect(children[1].kill).toHaveBeenCalled()
    expect(engine.state).toBe(STATES.RESTARTING)
    await restartWith(1000)
    expect(engine.state).toBe(STATES.READY)
    // Killing the hung process was not reported as a second crash.
    expect(spawnMock).toHaveBeenCalledTimes(3)
  })
})

describe("stop", () => {
  it("sends shutdown, closes stdin and resolves when the engine exits", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const stopped = engine.stop()
    expect(child.written.at(-1)).toMatchObject({ cmd: "shutdown" })
    expect(child.stdin.end).toHaveBeenCalled()
    child.exit(0)
    await stopped
    expect(engine.state).toBe(STATES.STOPPED)
    expect(child.kill).not.toHaveBeenCalled()
  })

  it("does not restart after a stop", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const stopped = engine.stop()
    child.exit(0)
    await stopped
    await tick(600000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it("kills an engine that ignores shutdown", async () => {
    const engine = setup({ stopGraceMs: 1500 })
    const child = await startReady(engine)
    const stopped = engine.stop()
    await tick(1499)
    expect(child.kill).not.toHaveBeenCalled()
    await tick(1)
    expect(child.kill).toHaveBeenCalled()
    await stopped
    expect(engine.state).toBe(STATES.STOPPED)
  })

  it("cancels a pending restart", async () => {
    const engine = setup()
    const first = await startReady(engine)
    first.exit(1)
    expect(engine.state).toBe(STATES.RESTARTING)
    await engine.stop()
    expect(engine.state).toBe(STATES.STOPPED)
    await tick(600000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it("is safe when nothing is running", async () => {
    const engine = setup()
    await expect(engine.stop()).resolves.toBeUndefined()
    expect(engine.state).toBe(STATES.STOPPED)
  })

  it("rejects requests that were waiting", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const waiting = engine.request("play")
    const assertion = expect(waiting).rejects.toMatchObject({ code: "engine_exited" })
    const stopped = engine.stop()
    child.exit(0)
    await stopped
    await assertion
  })
})

describe("analyze", () => {
  it("is answered by the analysis event with its id", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const p = engine.request("analyze", { path: "/a.flac" }, { reply: "analysis" })
    await tick()
    const { id } = child.written.find((m) => m.cmd === "analyze")
    child.say({ event: "analysis", id, path: "/a.flac", waveform: [0.5] })
    await expect(p).resolves.toMatchObject({ waveform: [0.5] })
  })
})

describe("scan", () => {
  const scanned = (id, path, over = {}) => ({
    event: "scanned",
    id,
    path,
    loudness: { integrated_lufs: -14, loudness_range_lu: 6, sample_peak: 0.9, true_peak: 0.95, replaygain_gain_db: -4, duration_ms: 1000 },
    ...over,
  })

  it("sends the paths, reports each file as it finishes, and resolves with the album", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const seen = []
    const p = engine.scan(["/a.flac", "/b.flac"], { onFile: (ev) => seen.push(ev.path) })
    await tick()
    const cmd = child.written.find((m) => m.cmd === "scan")
    expect(cmd.paths).toEqual(["/a.flac", "/b.flac"])

    child.say(scanned(cmd.id, "/a.flac"))
    await tick()
    expect(seen).toEqual(["/a.flac"])
    child.say(scanned(cmd.id, "/b.flac"))
    child.say({ event: "scan_done", id: cmd.id, album: { integrated_lufs: -14, replaygain_gain_db: -4, peak: 0.95 } })
    const done = await p
    expect(seen).toEqual(["/a.flac", "/b.flac"])
    expect(done.files.map((f) => f.path)).toEqual(["/a.flac", "/b.flac"])
    expect(done.album).toEqual({ integrated_lufs: -14, replaygain_gain_db: -4, peak: 0.95 })
  })

  it("resolves with no album when no file could be measured", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const p = engine.scan(["/silent.flac"])
    await tick()
    const id = child.written.find((m) => m.cmd === "scan").id
    child.say({ event: "scanned", id, path: "/silent.flac", error: { code: "decode_failed", message: "silent" } })
    child.say({ event: "scan_done", id })
    const done = await p
    expect(done.album).toBeNull()
    expect(done.files[0].error.code).toBe("decode_failed")
  })

  it("keeps two scans apart by id", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const a = engine.scan(["/a.flac"])
    const b = engine.scan(["/b.flac"])
    await tick()
    const [ida, idb] = child.written.filter((m) => m.cmd === "scan").map((m) => m.id)
    child.say(scanned(idb, "/b.flac"))
    child.say({ event: "scan_done", id: idb, album: { integrated_lufs: -10, replaygain_gain_db: -8, peak: 1 } })
    child.say(scanned(ida, "/a.flac"))
    child.say({ event: "scan_done", id: ida, album: { integrated_lufs: -20, replaygain_gain_db: 2, peak: 0.5 } })
    expect((await a).files.map((f) => f.path)).toEqual(["/a.flac"])
    expect((await b).files.map((f) => f.path)).toEqual(["/b.flac"])
  })

  it("rejects with the engine's error code when the scan is refused", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const p = engine.scan([])
    const assertion = expect(p).rejects.toMatchObject({ code: "bad_request" })
    await tick()
    const id = child.written.find((m) => m.cmd === "scan").id
    child.say({ event: "error", id, code: "bad_request", message: "no paths" })
    await assertion
  })

  it("rejects when the engine is not running", async () => {
    const engine = setup()
    await expect(engine.scan(["/a.flac"])).rejects.toMatchObject({ code: "not_running" })
  })

  it("rejects when the engine's stdin is already closed", async () => {
    const engine = setup()
    const child = await startReady(engine)
    child.stdin.destroyed = true
    await expect(engine.scan(["/a.flac"])).rejects.toMatchObject({ code: "not_running" })
  })

  it("rejects when the engine dies in the middle of a scan", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const p = engine.scan(["/a.flac"])
    const assertion = expect(p).rejects.toBeInstanceOf(EngineError)
    await tick()
    child.exit(1)
    await tick()
    await assertion
  })

  it("gives up when no file finishes for the idle timeout, but a finishing file restarts the clock", async () => {
    const engine = setup({ scanIdleTimeoutMs: 1000 })
    const child = await startReady(engine)
    const p = engine.scan(["/a.flac", "/b.flac"])
    let settled = false
    p.catch(() => {}).finally(() => (settled = true))
    const assertion = expect(p).rejects.toMatchObject({ code: "timeout" })
    await tick()
    const id = child.written.find((m) => m.cmd === "scan").id
    await tick(800)
    child.say(scanned(id, "/a.flac")) // restarts the clock
    await tick(800) // 1600 ms in total, but only 800 ms since the last file
    expect(settled).toBe(false) // it did not give up while files were still arriving
    child.say(scanned(id, "/b.flac"))
    await tick(800)
    expect(settled).toBe(false)
    await tick(300) // now quiet for longer than the limit
    expect(settled).toBe(true)
    await assertion
  })

  it("survives a callback that throws", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const p = engine.scan(["/a.flac"], { onFile: () => { throw new Error("boom") } })
    await tick()
    const id = child.written.find((m) => m.cmd === "scan").id
    child.say(scanned(id, "/a.flac"))
    child.say({ event: "scan_done", id, album: { integrated_lufs: -14, replaygain_gain_db: -4, peak: 1 } })
    expect((await p).files).toHaveLength(1)
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("scan callback failed"))
  })

  it("does not announce scan events as notifications to other listeners' requests", async () => {
    const engine = setup()
    const child = await startReady(engine)
    const events = []
    engine.on("event", (ev) => events.push(ev.event))
    const p = engine.scan(["/a.flac"])
    await tick()
    const id = child.written.find((m) => m.cmd === "scan").id
    child.say(scanned(id, "/a.flac"))
    child.say({ event: "scan_done", id })
    await p
    expect(events).not.toContain("scanned")
    expect(events).not.toContain("scan_done")
  })
})

describe("shared engine", () => {
  const OLD_ENV = process.env.ECHOVAULT_ENGINE_PATH

  afterEach(async () => {
    await stopEngine()
    if (OLD_ENV === undefined) delete process.env.ECHOVAULT_ENGINE_PATH
    else process.env.ECHOVAULT_ENGINE_PATH = OLD_ENV
  })

  it("stopEngine is safe when it was never started", async () => {
    await expect(stopEngine()).resolves.toBeUndefined()
    expect(getEngine()).toBeNull()
  })

  it("startEngine rejects with not_found when there is no binary", async () => {
    delete process.env.ECHOVAULT_ENGINE_PATH
    await expect(startEngine()).rejects.toMatchObject({ code: "not_found" })
    expect(getEngine()).toBeNull()
  })

  it("startEngine starts it once and stopEngine stops it", async () => {
    // Any file that exists will do: spawn is mocked.
    process.env.ECHOVAULT_ENGINE_PATH = process.execPath
    spawnMock.mockImplementation(() => nextChild())

    const starting = startEngine({ args: ["--null-output"] })
    await tick()
    children.at(-1).ready()
    await tick()
    const engine = await starting
    expect(getEngine()).toBe(engine)
    expect(await startEngine()).toBe(engine)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(spawnMock.mock.calls[0][0]).toBe(process.execPath)

    const stopping = stopEngine()
    children.at(-1).exit(0)
    await stopping
    expect(getEngine()).toBeNull()
  })

  it("does not keep a failed engine around", async () => {
    process.env.ECHOVAULT_ENGINE_PATH = process.execPath
    spawnMock.mockImplementation(() => nextChild())
    const starting = startEngine()
    const assertion = expect(starting).rejects.toMatchObject({ code: "protocol_mismatch" })
    await tick()
    children.at(-1).ready({ protocol_version: 99 })
    await assertion
    expect(getEngine()).toBeNull()
  })
})
