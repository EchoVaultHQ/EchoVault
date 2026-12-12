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

  function settle(job, state, patch = {}) {
    Object.assign(job, patch, { state });
    runtime.delete(job.id);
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
    const rt = { startedAt: now(), lastT: now(), lastPct: 0, ticks: 0, secPerPct: null, handle: null };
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
      job.outputPath = uniqueOutputPath(ctx.output.path, job.inputPath);
      handle = startInference({ ...ctx.paths, input: job.inputPath, output: job.outputPath }, onProgress);
    } catch (err) {
      safeRm(job.outputPath);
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
        safeRm(job.outputPath);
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
          const out = job.outputPath;
          try {
            rt?.handle?.cancel();
          } catch {
            // the process may already be gone
          }
          safeRm(out);
          settle(job, "canceled", { etaSec: null });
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
      concurrency = n === 2 ? 2 : 1;
      emit("state", snapshot());
      pump();
    },

    snapshot,
  };
}
