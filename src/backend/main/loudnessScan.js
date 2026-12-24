// Measures the loudness of the library with the native engine's `scan` command
// and keeps the results, so normalization can level files that carry no
// ReplayGain tags. This module knows nothing about SQLite, Electron or the
// process: it is handed a store, an engine lease and an event sink.

/** Tracks of one album in one folder are scanned together, so they get an album gain. */
export function groupKey(row) {
  const album = (row.album ?? "").trim().toLowerCase()
  return album ? `${row.folder_id ?? 0}|${album}` : `track:${row.id}`
}

/**
 * The groups that still need scanning: every group with at least one
 * unscanned track, with all its tracks (an album gain from only the new
 * tracks would be wrong). Order follows the rows.
 */
export function planGroups(rows) {
  const groups = new Map()
  for (const row of rows) {
    if (!row.file_path) continue
    const key = groupKey(row)
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { key, tracks: [], pending: false }))
    group.tracks.push({ id: row.id, file_path: row.file_path, title: row.title })
    if (row.loudness_scanned_at == null) group.pending = true
  }
  return [...groups.values()].filter((g) => g.pending)
}

/** Scans sent to the engine at once; it runs at most this many side by side. */
const IN_FLIGHT = 4

const finite = (n) => typeof n === "number" && Number.isFinite(n)

export function idleState() {
  return { phase: "idle", total: 0, done: 0, title: "", error: null }
}

/**
 * @param {object} deps
 * @param {object} deps.store          { candidates(), saveTrack(id, m|null), saveAlbum(ids, a) }
 * @param {Function} deps.leaseEngine  () => Promise<engine>; rejects with an error that has `code`
 * @param {Function} deps.releaseEngine () => Promise
 * @param {Function} [deps.emit]       called with the state on every change
 * @param {object} [deps.log]
 */
export function createLoudnessScan({ store, leaseEngine, releaseEngine, emit = () => {}, log = console }) {
  let state = idleState()
  let cancelRequested = false
  let starting = false
  let running = null

  const publish = (patch) => {
    state = { ...state, ...patch }
    emit(state)
  }

  async function run(engine, groups) {
    let done = 0
    let next = 0
    let failure = null

    async function measureGroup(group) {
      const byPath = new Map(group.tracks.map((t) => [t.file_path, t]))
      const measured = []
      const result = await engine.scan(
        group.tracks.map((t) => t.file_path),
        {
          onFile: (ev) => {
            const track = byPath.get(ev.path)
            if (!track) return
            const l = ev.loudness
            const peak = finite(l?.true_peak) ? l.true_peak : l?.sample_peak
            if (l && finite(l.integrated_lufs) && finite(l.replaygain_gain_db) && finite(peak) && peak > 0) {
              store.saveTrack(track.id, { lufs: l.integrated_lufs, gainDb: l.replaygain_gain_db, peak })
              measured.push(track.id)
            } else {
              // silent, too short, or unreadable: do not try this file again on every scan
              store.saveTrack(track.id, null)
            }
            done += 1
            publish({ done, title: track.title ?? "" })
          },
        }
      )
      const album = result.album
      if (measured.length && album && finite(album.replaygain_gain_db) && finite(album.peak) && album.peak > 0) {
        store.saveAlbum(measured, { gainDb: album.replaygain_gain_db, peak: album.peak })
      }
    }

    // The engine measures separate scans side by side, so keep a few in flight.
    async function worker() {
      while (next < groups.length && !cancelRequested && !failure) {
        await measureGroup(groups[next++]).catch((err) => (failure ??= err))
      }
    }

    try {
      await Promise.all(Array.from({ length: IN_FLIGHT }, worker))
      if (failure) throw failure
      publish(next < groups.length ? { phase: "canceled" } : { phase: "done", title: "" })
    } catch (err) {
      log.warn?.(`loudness :: scan stopped :: ${err.code ?? ""} ${err.message}`)
      publish({ phase: "error", error: { code: err.code ?? "failed", message: err.message } })
    } finally {
      await Promise.resolve(releaseEngine()).catch((err) => log.warn?.(`loudness :: release failed :: ${err.message}`))
    }
  }

  /**
   * Scan whatever has not been scanned. Resolves { ok: true, started, total }
   * once the scan is under way (progress comes through `emit`), or
   * { ok: false, code, message } when it could not begin (no engine installed...).
   */
  async function start() {
    if (running || starting) return { ok: true, started: false, total: state.total }
    starting = true
    try {
      const groups = planGroups(store.candidates())
      const total = groups.reduce((n, g) => n + g.tracks.length, 0)
      if (total === 0) {
        state = { ...idleState(), phase: "done" }
        emit(state)
        return { ok: true, started: false, total: 0 }
      }
      let engine
      try {
        engine = await leaseEngine()
      } catch (err) {
        return { ok: false, code: err.code ?? "failed", message: err.message }
      }
      cancelRequested = false
      state = { phase: "scanning", total, done: 0, title: "", error: null }
      emit(state)
      running = run(engine, groups).finally(() => {
        running = null
      })
      return { ok: true, started: true, total }
    } finally {
      starting = false
    }
  }

  /** Stop after the albums being measured (the engine cannot cancel a scan in progress). */
  function cancel() {
    if (!running) return { ok: true, running: false }
    cancelRequested = true
    publish({ phase: "stopping" })
    return { ok: true, running: true }
  }

  /** Forget every measurement. Refused while a scan runs. */
  function reset() {
    if (running || starting) return { ok: false, code: "busy" }
    store.reset()
    state = idleState()
    emit(state)
    return { ok: true }
  }

  return {
    start,
    cancel,
    reset,
    getState: () => state,
    /** Resolves when the running scan (if any) has finished. For tests and quit. */
    whenIdle: () => running ?? Promise.resolve(),
  }
}
