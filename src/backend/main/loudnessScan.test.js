import { describe, it, expect, vi } from "vitest"
import { planGroups, groupKey, createLoudnessScan, idleState } from "./loudnessScan.js"

const row = (id, album, over = {}) => ({
  id,
  file_path: `/m/${id}.flac`,
  title: `T${id}`,
  album,
  artist: "A",
  folder_id: 1,
  loudness_scanned_at: null,
  ...over,
})

describe("planGroups", () => {
  it("keeps the tracks of an album in one folder together", () => {
    const groups = planGroups([row(1, "Abbey Road"), row(2, "abbey road "), row(3, "Revolver")])
    expect(groups.map((g) => g.tracks.map((t) => t.id))).toEqual([[1, 2], [3]])
  })

  it("keeps the same album name in two folders apart", () => {
    const groups = planGroups([row(1, "Greatest Hits", { folder_id: 1 }), row(2, "Greatest Hits", { folder_id: 2 })])
    expect(groups).toHaveLength(2)
  })

  it("scans each track without an album on its own", () => {
    const groups = planGroups([row(1, ""), row(2, null), row(3, undefined)])
    expect(groups.map((g) => g.tracks.length)).toEqual([1, 1, 1])
  })

  it("leaves out groups that are fully scanned", () => {
    const done = "2026-01-01"
    expect(planGroups([row(1, "X", { loudness_scanned_at: done }), row(2, "X", { loudness_scanned_at: done })])).toEqual([])
  })

  it("rescans a whole album when one of its tracks is new, so the album gain is right", () => {
    const groups = planGroups([row(1, "X", { loudness_scanned_at: "2026-01-01" }), row(2, "X")])
    expect(groups).toHaveLength(1)
    expect(groups[0].tracks.map((t) => t.id)).toEqual([1, 2])
  })

  it("skips rows without a path", () => {
    expect(planGroups([row(1, "X", { file_path: null })])).toEqual([])
  })

  it("groupKey ignores case and spaces in the album name", () => {
    expect(groupKey(row(1, " The Album "))).toBe(groupKey(row(2, "the album")))
  })
})

/** A store held in memory; rows are what saveTrack / saveAlbum were asked to write. */
function memoryStore(rows) {
  const saved = { tracks: new Map(), albums: [] }
  return {
    saved,
    candidates: () => rows,
    saveTrack: vi.fn((id, m) => saved.tracks.set(id, m)),
    saveAlbum: vi.fn((ids, a) => saved.albums.push({ ids, ...a })),
    reset: vi.fn(),
  }
}

const measured = (path, gain = -4) => ({
  event: "scanned",
  path,
  loudness: { integrated_lufs: -14, loudness_range_lu: 5, sample_peak: 0.8, true_peak: 0.9, replaygain_gain_db: gain, duration_ms: 1000 },
})
const failed = (path) => ({ event: "scanned", path, error: { code: "decode_failed", message: "silent" } })

/** An engine whose scan answers immediately with `answer(paths)`, or waits for a gate. */
function fakeEngine(answer, { gates } = {}) {
  let call = 0
  return {
    scan: vi.fn(async (paths, { onFile }) => {
      const gate = gates?.[call++]
      if (gate) await gate
      const files = answer(paths)
      files.forEach((f) => onFile(f))
      const ok = files.filter((f) => f.loudness)
      return { files, album: ok.length ? { integrated_lufs: -14, replaygain_gain_db: -3, peak: 0.95 } : null }
    }),
  }
}

function make({ rows, engine, lease } = {}) {
  const store = memoryStore(rows)
  const events = []
  const releaseEngine = vi.fn(async () => {})
  const leaseEngine = lease ?? vi.fn(async () => engine)
  const job = createLoudnessScan({
    store,
    leaseEngine,
    releaseEngine,
    emit: (s) => events.push(s),
    log: { warn: vi.fn() },
  })
  return { job, store, events, releaseEngine, leaseEngine }
}

describe("createLoudnessScan", () => {
  it("measures every track, saves the track and album numbers, and reports progress", async () => {
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)))
    const { job, store, events, releaseEngine } = make({ rows: [row(1, "A"), row(2, "A"), row(3, "B")], engine })

    const started = await job.start()
    expect(started).toEqual({ ok: true, started: true, total: 3 })
    await job.whenIdle()

    expect(engine.scan).toHaveBeenCalledTimes(2) // one call per album
    expect(engine.scan.mock.calls[0][0]).toEqual(["/m/1.flac", "/m/2.flac"])
    expect(store.saved.tracks.get(1)).toEqual({ lufs: -14, gainDb: -4, peak: 0.9 })
    expect(store.saved.albums.map((a) => a.ids)).toEqual([[1, 2], [3]])
    expect(store.saved.albums[0]).toMatchObject({ gainDb: -3, peak: 0.95 })
    expect(job.getState()).toMatchObject({ phase: "done", total: 3, done: 3 })
    expect(events.filter((s) => s.phase === "scanning").map((s) => s.done)).toEqual([0, 1, 2, 3])
    expect(releaseEngine).toHaveBeenCalledTimes(1)
  })

  it("marks a file with no measurable loudness as scanned, and leaves it out of the album", async () => {
    const engine = fakeEngine((paths) => [measured(paths[0]), failed(paths[1])])
    const { job, store } = make({ rows: [row(1, "A"), row(2, "A")], engine })
    await job.start()
    await job.whenIdle()
    expect(store.saved.tracks.get(2)).toBeNull()
    expect(store.saved.tracks.get(1)).not.toBeNull()
    expect(store.saved.albums[0].ids).toEqual([1])
    expect(job.getState().done).toBe(2)
  })

  it("saves no album gain when nothing in the album could be measured", async () => {
    const engine = fakeEngine((paths) => paths.map(failed))
    const { job, store } = make({ rows: [row(1, "A")], engine })
    await job.start()
    await job.whenIdle()
    expect(store.saved.albums).toEqual([])
  })

  it("treats nonsense numbers as unmeasurable, and falls back to the sample peak", async () => {
    const engine = fakeEngine(() => [
      { event: "scanned", path: "/m/1.flac", loudness: { integrated_lufs: -14, replaygain_gain_db: NaN, true_peak: 1 } },
      { event: "scanned", path: "/m/2.flac", loudness: { integrated_lufs: -14, replaygain_gain_db: -2, sample_peak: 0.7 } },
      { event: "scanned", path: "/m/3.flac", loudness: { integrated_lufs: -14, replaygain_gain_db: -2, true_peak: 0 } },
    ])
    const { job, store } = make({ rows: [row(1, "A"), row(2, "A"), row(3, "A")], engine })
    await job.start()
    await job.whenIdle()
    expect(store.saved.tracks.get(1)).toBeNull()
    expect(store.saved.tracks.get(2)).toEqual({ lufs: -14, gainDb: -2, peak: 0.7 })
    expect(store.saved.tracks.get(3)).toBeNull()
  })

  it("ignores a result for a path it did not ask about", async () => {
    const engine = fakeEngine(() => [measured("/elsewhere.flac"), measured("/m/1.flac")])
    const { job, store } = make({ rows: [row(1, "A")], engine })
    await job.start()
    await job.whenIdle()
    expect([...store.saved.tracks.keys()]).toEqual([1])
  })

  it("does nothing when everything is already scanned", async () => {
    const { job, leaseEngine, events } = make({ rows: [row(1, "A", { loudness_scanned_at: "2026-01-01" })] })
    expect(await job.start()).toEqual({ ok: true, started: false, total: 0 })
    expect(leaseEngine).not.toHaveBeenCalled()
    expect(events.at(-1)).toMatchObject({ phase: "done", total: 0 })
  })

  it("reports why it could not begin, without touching the state", async () => {
    const lease = vi.fn(async () => {
      throw Object.assign(new Error("engine is not installed"), { code: "not_installed" })
    })
    const { job, events, releaseEngine } = make({ rows: [row(1, "A")], lease })
    expect(await job.start()).toEqual({ ok: false, code: "not_installed", message: "engine is not installed" })
    expect(events).toEqual([])
    expect(releaseEngine).not.toHaveBeenCalled()
    expect(job.getState().phase).toBe("idle")
  })

  const singles = (n) => Array.from({ length: n }, (_, i) => row(i + 1, ""))

  it("keeps several groups in flight, so the engine can measure them side by side", async () => {
    let open
    const gate = new Promise((r) => (open = r))
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)), { gates: Array(10).fill(gate) })
    const { job, store, releaseEngine } = make({ rows: singles(10), engine })
    await job.start()
    expect(engine.scan).toHaveBeenCalledTimes(4)
    open()
    await job.whenIdle()
    expect(store.saved.tracks.size).toBe(10)
    expect(job.getState()).toMatchObject({ phase: "done", done: 10 })
    expect(releaseEngine).toHaveBeenCalledTimes(1)
  })

  it("keeps what it measured, reports the error, and releases the engine when the engine fails midway", async () => {
    let n = 0
    const engine = {
      scan: vi.fn(async (paths, { onFile }) => {
        if (++n === 2) throw Object.assign(new Error("engine exited"), { code: "not_running" })
        await Promise.resolve()
        paths.forEach((p) => onFile(measured(p)))
        return { files: [], album: { replaygain_gain_db: -3, peak: 1 } }
      }),
    }
    const { job, store, releaseEngine } = make({ rows: singles(10), engine })
    await job.start()
    await job.whenIdle()
    expect(engine.scan).toHaveBeenCalledTimes(4) // nothing new after the failure
    expect([...store.saved.tracks.keys()]).toEqual([1, 3, 4]) // the others in flight were kept
    expect(job.getState()).toMatchObject({ phase: "error", done: 3, error: { code: "not_running" } })
    expect(releaseEngine).toHaveBeenCalledTimes(1)
  })

  it("stops after the groups being measured when cancelled, and a later scan resumes", async () => {
    let open
    const gate = new Promise((r) => (open = r))
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)), { gates: Array(4).fill(gate) })
    const { job, store } = make({ rows: singles(10), engine })
    await job.start()
    expect(job.cancel()).toEqual({ ok: true, running: true })
    expect(job.getState().phase).toBe("stopping")
    open()
    await job.whenIdle()
    expect(engine.scan).toHaveBeenCalledTimes(4) // the four in progress finished, nothing after them
    expect([...store.saved.tracks.keys()]).toEqual([1, 2, 3, 4])
    expect(job.getState().phase).toBe("canceled")
  })

  it("cancel with nothing running does nothing", () => {
    const { job } = make({ rows: [] })
    expect(job.cancel()).toEqual({ ok: true, running: false })
  })

  it("does not start a second scan while one runs, or while one is starting", async () => {
    let open
    const gate = new Promise((r) => (open = r))
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)), { gates: [gate] })
    const { job, leaseEngine } = make({ rows: [row(1, "A")], engine })
    const [a, b] = await Promise.all([job.start(), job.start()])
    expect([a.started, b.started].sort()).toEqual([false, true])
    expect((await job.start()).started).toBe(false)
    expect(leaseEngine).toHaveBeenCalledTimes(1)
    open()
    await job.whenIdle()
  })

  it("can be started again after it finished", async () => {
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)))
    const { job, leaseEngine } = make({ rows: [row(1, "A")], engine })
    await job.start()
    await job.whenIdle()
    await job.start() // the fake store still reports the track as unscanned
    await job.whenIdle()
    expect(leaseEngine).toHaveBeenCalledTimes(2)
  })

  it("refuses to reset while scanning, and resets when idle", async () => {
    let open
    const gate = new Promise((r) => (open = r))
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)), { gates: [gate] })
    const { job, store } = make({ rows: [row(1, "A")], engine })
    await job.start()
    expect(job.reset()).toEqual({ ok: false, code: "busy" })
    expect(store.reset).not.toHaveBeenCalled()
    open()
    await job.whenIdle()
    expect(job.reset()).toEqual({ ok: true })
    expect(store.reset).toHaveBeenCalledTimes(1)
    expect(job.getState()).toEqual(idleState())
  })

  it("survives the release failing", async () => {
    const engine = fakeEngine((paths) => paths.map((p) => measured(p)))
    const store = memoryStore([row(1, "A")])
    const log = { warn: vi.fn() }
    const job = createLoudnessScan({ store, leaseEngine: async () => engine, releaseEngine: async () => { throw new Error("stuck") }, log })
    await job.start()
    await job.whenIdle()
    expect(job.getState().phase).toBe("done")
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("release failed"))
  })
})
