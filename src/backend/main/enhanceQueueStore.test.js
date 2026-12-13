import { describe, it, expect, afterAll } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { saveQueueInputs, loadQueueInputs } from "./enhanceQueueStore.js"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enhq-store-"))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const real = path.join(dir, "a.mp3")
fs.writeFileSync(real, "x")
const job = (o) => ({ inputPath: real, title: "A", artist: "B", sizeBytes: 1, trackId: 3, state: "queued", pct: 50, ...o })

describe("enhance queue persistence", () => {
  it("saves only unfinished inputs and drops progress", () => {
    const file = path.join(dir, "q1.json")
    const n = saveQueueInputs(fs, file, [job(), job({ state: "running" }), job({ state: "done" }), job({ state: "error" })])
    expect(n).toBe(2)
    const body = JSON.parse(fs.readFileSync(file, "utf8"))
    expect(body.jobs[0]).toEqual({ inputPath: real, title: "A", artist: "B", sizeBytes: 1, trackId: 3 })
    expect(body.jobs[0].pct).toBeUndefined()
  })

  it("removes the file when nothing is pending", () => {
    const file = path.join(dir, "q2.json")
    saveQueueInputs(fs, file, [job()])
    expect(fs.existsSync(file)).toBe(true)
    saveQueueInputs(fs, file, [job({ state: "done" })])
    expect(fs.existsSync(file)).toBe(false)
  })

  it("restores entries whose source still exists and skips the rest", () => {
    const file = path.join(dir, "q3.json")
    saveQueueInputs(fs, file, [job(), job({ inputPath: path.join(dir, "gone.mp3") })])
    const restored = loadQueueInputs(fs, file)
    expect(restored).toHaveLength(1)
    expect(restored[0].inputPath).toBe(real)
  })

  it("tolerates a missing, corrupt or wrong-version file", () => {
    expect(loadQueueInputs(fs, path.join(dir, "nope.json"))).toEqual([])
    const bad = path.join(dir, "bad.json")
    fs.writeFileSync(bad, "{not json")
    expect(loadQueueInputs(fs, bad)).toEqual([])
    fs.writeFileSync(bad, JSON.stringify({ version: 99, jobs: [job()] }))
    expect(loadQueueInputs(fs, bad)).toEqual([])
  })
})
