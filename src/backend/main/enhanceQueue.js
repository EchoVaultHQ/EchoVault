// Enhance queue engine: a closure-based state machine. No electron/fs imports;
// everything external is injected through `deps`.

const EMA_ALPHA = 0.3;

export function createEnhanceQueue(deps) {
  const {
    startInference,
    addEnhancedTrack,
    uniqueOutputPath,
    getPaths,
    resolveOutput,
    emit,
    power,
    rm,
    now,
    // optional: infer into a scratch file, then move it into place on success
    tempPath,
    moveFile,
  } = deps;

  const jobs = [];
  // Internal per-job runtime data (never exposed): handle, timing, ETA state.
  const runtime = new Map();
  let nextId = 1;
  let concurrency = 1;
  let running = false;
  let powerOn = false;
  let ctx = null; // { output, paths } resolved once per start()
  let batch = { done: 0, failed: 0, canceled: 0 };
  const finishedDurations = [];
  // Output paths claimed by jobs in flight: concurrent jobs share base names but
  // the binary only creates its file late, so existsSync alone can't tell.
  const reserved = new Set();

  const copyJob = (j) => ({ ...j, newTrack: j.newTrack ? { ...j.newTrack } : null });

  function snapshot() {
    const copies = jobs.map(copyJob);
    const active = jobs.filter((j) => j.state !== "canceled");
    const overallPct = active.length
      ? Math.round(
          active.reduce((s, j) => s + (j.state === "queued" ? 0 : j.state === "running" ? j.pct : 100), 0) /
            active.length,
        )
      : 0;
    const runningJobs = jobs.filter((j) => j.state === "running");
    const queuedCount = jobs.filter((j) => j.state === "queued").length;
    let etaSec = null;
    const etas = runningJobs.map((j) => j.etaSec).filter((e) => e != null);
    if (etas.length) {
      const avg = finishedDurations.length
        ? finishedDurations.reduce((a, b) => a + b, 0) / finishedDurations.length
        : 0;
      etaSec = Math.max(...etas) + avg * queuedCount;
    }
    return { jobs: copies, running, concurrency, overallPct, etaSec };
  }

  function emitJob(job) {
    emit("job", copyJob(job));
    emit("state", snapshot());
  }

  function syncPower() {
    const any = jobs.some((j) => j.state === "running");
    if (any && !powerOn) {
      powerOn = true;
      power.start();
    } else if (!any && powerOn) {
      powerOn = false;
      power.stop();
    }
  }

  function settle(job, state, patch = {}, keepReserved = false) {
    Object.assign(job, patch, { state });
    runtime.delete(job.id);
    if (!keepReserved && job.outputPath) reserved.delete(job.outputPath);
    if (running) {
      if (state === "done") batch.done++;
      else if (state === "error") batch.failed++;
      else if (state === "canceled") batch.canceled++;
    }
    syncPower();
    emitJob(job);
  }

  function safeRm(p) {
    if (!p) return;
    try {
      rm(p);
    } catch {
      // best-effort cleanup of partial output
    }
  }

  function launch(job) {
    const rt = { startedAt: now(), lastT: now(), lastPct: 0, ticks: 0, secPerPct: null, handle: null, tmp: null };
    runtime.set(job.id, rt);
    job.state = "running";
    job.pct = 0;
    job.etaSec = null;
    job.error = null;
    job.newTrack = null;
    job.outputPath = null;
    syncPower();

    const onProgress = (pctRaw) => {
      if (runtime.get(job.id) !== rt || job.state !== "running") return;
      const pct = Math.max(0, Math.min(100, Number(pctRaw) || 0));
      const t = now();
      rt.ticks++;
      if (pct > rt.lastPct && t >= rt.lastT) {
        const spp = (t - rt.lastT) / 1000 / (pct - rt.lastPct);
        rt.secPerPct = rt.secPerPct == null ? spp : EMA_ALPHA * spp + (1 - EMA_ALPHA) * rt.secPerPct;
      }
      rt.lastT = t;
      rt.lastPct = Math.max(rt.lastPct, pct);
      job.pct = pct;
      job.etaSec = rt.ticks >= 2 && rt.secPerPct != null ? (100 - pct) * rt.secPerPct : null;
      emitJob(job);
    };

    let handle;
    try {
      job.outputPath = uniqueOutputPath(ctx.output.path, job.inputPath, (p) => reserved.has(p));
      reserved.add(job.outputPath);
      rt.tmp = tempPath ? tempPath(job.outputPath) : job.outputPath;
      handle = startInference({ ...ctx.paths, input: job.inputPath, output: rt.tmp }, onProgress);
    } catch (err) {
      safeRm(rt.tmp);
      settle(job, "error", { error: err?.message || String(err) });
      return;
    }
    rt.handle = handle;
    emitJob(job);

    const stale = () => runtime.get(job.id) !== rt || job.state !== "running";

    handle.promise
      .then(async () => {
        if (stale()) return;
        rt.committing = true; // cancel is a no-op from here: the DB row is about to exist
        if (rt.tmp !== job.outputPath) await moveFile(rt.tmp, job.outputPath);
        const newTrack = await addEnhancedTrack({
          flacPath: job.outputPath,
          folderId: ctx.output.folderId,
          sourceTitle: job.title,
          sourceArtist: job.artist,
          trackId: job.trackId,
        });
        if (stale()) return;
        finishedDurations.push((now() - rt.startedAt) / 1000);
        settle(job, "done", { pct: 100, etaSec: null, newTrack: newTrack ?? null });
      })
      .catch((err) => {
        if (stale()) return;
        safeRm(rt.tmp);
        if (rt.tmp !== job.outputPath) safeRm(job.outputPath);
        if (err && err.canceled) settle(job, "canceled", { etaSec: null });
        else settle(job, "error", { error: err?.message || String(err), etaSec: null });
      })
      .finally(() => pump());
  }

  function pump() {
    if (!running || !ctx) return;
    while (jobs.filter((j) => j.state === "running").length < concurrency) {
      const next = jobs.find((j) => j.state === "queued");
      if (!next) break;
      launch(next);
    }
    if (!jobs.some((j) => j.state === "queued" || j.state === "running")) {
      running = false;
      ctx = null;
      const counts = batch;
      batch = { done: 0, failed: 0, canceled: 0 };
      emit("state", snapshot());
      emit("batch-done", counts);
    }
  }

  async function begin() {
    try {
      const output = await resolveOutput();
      const paths = await getPaths();
      ctx = { output, paths };
    } catch (err) {
      const message = err?.message || String(err);
      for (const j of jobs.filter((x) => x.state === "queued")) {
        j.error = message;
        j.state = "error";
        batch.failed++;
        emitJob(j);
      }
      ctx = {};
    }
    pump();
  }

  return {
    add(candidates) {
      const created = candidates.map((c) => ({
        id: `job-${nextId++}`,
        inputPath: c.inputPath,
        title: c.title,
        artist: c.artist,
        sizeBytes: c.sizeBytes ?? null,
        trackId: c.trackId ?? null,
        state: "queued",
        pct: 0,
        etaSec: null,
        outputPath: null,
        newTrack: null,
        error: null,
      }));
      for (const j of created) {
        jobs.push(j);
        emitJob(j);
      }
      if (running && ctx) pump();
      return created.map(copyJob);
    },

    start() {
      if (running) return;
      running = true;
      batch = { done: 0, failed: 0, canceled: 0 };
      emit("state", snapshot());
      begin();
    },

    cancel(jobId) {
      const targets = jobId ? jobs.filter((j) => j.id === jobId) : jobs.slice();
      for (const job of targets) {
        if (job.state === "queued") {
          settle(job, "canceled");
        } else if (job.state === "running") {
          const rt = runtime.get(job.id);
          if (rt?.committing) continue;
          const out = rt?.tmp ?? job.outputPath;
          const reservedPath = job.outputPath;
          const exited = rt?.handle?.promise;
          try {
            rt?.handle?.cancel();
          } catch {
            // the process may already be gone
          }
          // The child is killed asynchronously (Windows keeps the file locked
          // until it exits), so only delete the partial output once it has.
          Promise.resolve(exited)
            .catch(() => {})
            .finally(() => {
              safeRm(out);
              reserved.delete(reservedPath);
            });
          settle(job, "canceled", { etaSec: null }, true);
        }
      }
      pump();
    },

    retry(jobId) {
      const job = jobs.find((j) => j.id === jobId);
      if (!job || (job.state !== "error" && job.state !== "canceled")) return;
      job.state = "queued";
      job.pct = 0;
      job.etaSec = null;
      job.error = null;
      job.outputPath = null;
      job.newTrack = null;
      emitJob(job);
      if (running && ctx) pump();
    },

    remove(jobId) {
      const i = jobs.findIndex((j) => j.id === jobId);
      if (i === -1 || jobs[i].state !== "queued") return;
      jobs.splice(i, 1);
      emit("state", snapshot());
    },

    clearFinished() {
      for (let i = jobs.length - 1; i >= 0; i--) {
        if (["done", "error", "canceled"].includes(jobs[i].state)) jobs.splice(i, 1);
      }
      emit("state", snapshot());
    },

    setConcurrency(n) {
      concurrency = Math.min(4, Math.max(1, Math.round(Number(n)) || 1));
      emit("state", snapshot());
      pump();
    },

    snapshot,
  };
}
