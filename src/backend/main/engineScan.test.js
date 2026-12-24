import { describe, it, expect, vi } from "vitest"
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"

vi.mock("electron", () => ({ app: {} }))

import { runLibraryScan } from "./engineScan.js"

const line = (o) => JSON.stringify(o) + "\n"
const DONE = line({ event: "library_done", id: 1 })
const request = { roots: ["/m"], extensions: [".flac"], coverDir: "/c", known: [{ path: "/m/a", size: 1, mtimeMs: 2 }] }

/** A fake engine that writes `chunks` once it has been sent a request. */
function fakeSpawn(chunks, { code = 0, hang = false } = {}) {
  const child = new EventEmitter()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.written = ""
  child.kill = vi.fn(() => {
    child.stdout.end()
    child.emit("close", null)
  })
  child.stdin.on("data", (d) => {
    const first = !child.written
    child.written += d
    if (!first) return
    for (const c of chunks) child.stdout.write(c)
    if (hang) return
    child.stdout.end()
    setImmediate(() => child.emit("close", code))
  })
  const spawn = vi.fn(() => child)
  return { spawn, child }
}

const run = (fake, extra = {}) => {
  const messages = []
  const done = runLibraryScan(request, {
    binaryPath: "/engine",
    spawn: fake.spawn,
    onMessage: (m) => messages.push(m),
    ...extra,
  })
  return { done, messages }
}

describe("runLibraryScan", () => {
  it("sends the request in wire form and returns camelCase messages", async () => {
    const out = Buffer.from(
      line({ event: "ready" }) +
        line({ event: "library_total", id: 1, total: 1 }) +
        line({
          event: "library_file", id: 1, path: "/m/é.flac", dir: "/m", size: 1, mtime_ms: 9, unchanged: false, hash: "h",
          tags: { title: "T", bit_depth: 16, sample_rate: 44100 },
        }) +
        DONE
    )
    const cut = out.indexOf(Buffer.from("é")) + 1 // inside the two bytes of é
    const fake = fakeSpawn([out.subarray(0, cut), out.subarray(cut)])
    const { done, messages } = run(fake)
    await done
    expect(JSON.parse(fake.child.written.split("\n")[0])).toEqual({
      id: 1, cmd: "library_scan", roots: ["/m"], extensions: [".flac"], cover_dir: "/c",
      known: [{ path: "/m/a", size: 1, mtime_ms: 2 }],
    })
    expect(messages).toEqual([
      { type: "total", total: 1 },
      {
        type: "file", path: "/m/é.flac", dir: "/m", size: 1, mtimeMs: 9, unchanged: false, hash: "h",
        tags: { title: "T", bitDepth: 16, sampleRate: 44100 },
      },
    ])
  })

  it("never overlaps async handlers", async () => {
    let active = 0
    let worst = 0
    const fake = fakeSpawn([line({ event: "library_dir", path: "/a" }) + line({ event: "library_dir", path: "/b" }) + DONE])
    await run(fake, {
      onMessage: async () => {
        worst = Math.max(worst, ++active)
        await new Promise((r) => setTimeout(r, 5))
        active--
      },
    }).done
    expect(worst).toBe(1)
  })

  it("rejects a scan with no library_done", async () => {
    await expect(run(fakeSpawn([line({ event: "library_total", total: 0 })])).done).rejects.toThrow(/incomplete|exit/)
  })

  it("rejects when the engine does not know the command", async () => {
    const fake = fakeSpawn([line({ event: "error", id: null, code: "bad_request", message: "unknown variant" })], { hang: true })
    await expect(run(fake).done).rejects.toThrow(/unknown variant/)
    expect(fake.child.kill).toHaveBeenCalled()
  })

  it("kills the engine and rejects when aborted", async () => {
    const fake = fakeSpawn([line({ event: "library_total", total: 5 })], { hang: true })
    const abort = new AbortController()
    const { done } = run(fake, { signal: abort.signal, onMessage: () => abort.abort() })
    await expect(done).rejects.toThrow(/cancel/i)
    expect(fake.child.kill).toHaveBeenCalled()
  })

  it("rejects when there is no engine", async () => {
    await expect(runLibraryScan(request, { binaryPath: null, onMessage() {} })).rejects.toThrow(/engine/)
  })

  it("rejects, rather than hangs, when the engine cannot be started", async () => {
    await expect(runLibraryScan(request, { binaryPath: "/no/such/engine", onMessage() {} })).rejects.toThrow()
  }, 3000)
})
