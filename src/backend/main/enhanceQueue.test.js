import { describe, it, expect, vi } from "vitest";
import { createEnhanceQueue } from "./enhanceQueue.js";

const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

const cand = (n) => ({
  inputPath: `/in/${n}.mp3`,
  title: `T${n}`,
  artist: `A${n}`,
  sizeBytes: 1000,
  trackId: n,
});

function setup() {
  const inferences = []; // one per startInference call
  let clock = 0;
  const events = [];
  const powerLog = [];
  const deps = {
    startInference: vi.fn((args, onProgress) => {
      let resolve, reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const inf = {
        args,
        onProgress,
        resolve,
        reject,
        cancel: vi.fn(() => {
          const e = new Error("canceled");
          e.canceled = true;
          reject(e);
        }),
      };
      inferences.push(inf);
      return { promise, cancel: inf.cancel };
    }),
    addEnhancedTrack: vi.fn(async ({ flacPath, trackId }) => ({ id: 1000 + trackId, path: flacPath })),
    uniqueOutputPath: vi.fn((dir, input) => `${dir}/${input.split("/").pop()}.flac`),
    getPaths: vi.fn(async () => ({ binaryPath: "b", modelPath: "m", configPath: "c" })),
    resolveOutput: vi.fn(async () => ({ path: "/out", folderId: 7 })),
    emit: vi.fn((type, payload) => events.push({ type, payload })),
    power: {
      start: vi.fn(() => powerLog.push("start")),
      stop: vi.fn(() => powerLog.push("stop")),
    },
    rm: vi.fn(),
    now: vi.fn(() => clock),
  };
  const q = createEnhanceQueue(deps);
  return {
    q,
    deps,
    inferences,
    events,
    powerLog,
    tick: (ms) => {
      clock += ms;
    },
    stateOf: () => Object.fromEntries(q.snapshot().jobs.map((j) => [j.title, j.state])),
  };
}

describe("enhanceQueue", () => {
  it("runs jobs FIFO with concurrency 1", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2), cand(3)]);
    s.q.start();
    await flush();
    expect(s.inferences).toHaveLength(1);
    expect(s.inferences[0].args).toEqual({
      binaryPath: "b",
      modelPath: "m",
      configPath: "c",
      input: "/in/1.mp3",
      output: "/out/1.mp3.flac",
    });
    s.inferences[0].resolve();
    await flush();
    expect(s.inferences).toHaveLength(2);
    expect(s.inferences[1].args.input).toBe("/in/2.mp3");
    s.inferences[1].resolve();
    await flush();
    expect(s.inferences[2].args.input).toBe("/in/3.mp3");
    expect(s.deps.resolveOutput).toHaveBeenCalledTimes(1);
    expect(s.deps.getPaths).toHaveBeenCalledTimes(1);
  });

  it("clamps concurrency to 1..4 and runs four at once", async () => {
    const s = setup();
    s.q.setConcurrency(9);
    expect(s.q.snapshot().concurrency).toBe(4);
    s.q.setConcurrency(0);
    expect(s.q.snapshot().concurrency).toBe(1);
    s.q.setConcurrency("junk");
    expect(s.q.snapshot().concurrency).toBe(1);
    s.q.setConcurrency(4);
    s.q.add([cand(1), cand(2), cand(3), cand(4), cand(5)]);
    s.q.start();
    await flush();
    expect(s.inferences).toHaveLength(4);
  });

  it("runs two at once with concurrency 2 and holds the third", async () => {
    const s = setup();
    s.q.setConcurrency(2);
    s.q.add([cand(1), cand(2), cand(3)]);
    s.q.start();
    await flush();
    expect(s.inferences).toHaveLength(2);
    expect(s.stateOf()).toEqual({ T1: "running", T2: "running", T3: "queued" });
    s.inferences[1].resolve();
    await flush();
    expect(s.inferences).toHaveLength(3);
    expect(s.stateOf()).toEqual({ T1: "running", T2: "done", T3: "running" });
  });

  it("applies progress to pct and emits job events", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    s.q.start();
    await flush();
    s.inferences[0].onProgress(40);
    expect(s.q.snapshot().jobs[0].pct).toBe(40);
    const last = [...s.events].reverse().find((e) => e.type === "job");
    expect(last.payload).toMatchObject({ state: "running", pct: 40 });
  });

  it("completes a job, sets newTrack and emits batch-done once with counts", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    s.inferences[0].resolve();
    await flush();
    s.inferences[1].resolve();
    await flush();
    const jobs = s.q.snapshot().jobs;
    expect(jobs.map((j) => j.state)).toEqual(["done", "done"]);
    expect(jobs[0].newTrack).toEqual({ id: 1001, path: "/out/1.mp3.flac" });
    expect(s.deps.addEnhancedTrack).toHaveBeenCalledWith({
      flacPath: "/out/1.mp3.flac",
      folderId: 7,
      sourceTitle: "T1",
      sourceArtist: "A1",
      trackId: 1,
    });
    const done = s.events.filter((e) => e.type === "batch-done");
    expect(done).toHaveLength(1);
    expect(done[0].payload).toEqual({ done: 2, failed: 0, canceled: 0 });
    expect(s.q.snapshot().running).toBe(false);
  });

  it("records inference errors, cleans up, and continues with the next job", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    s.inferences[0].reject(new Error("boom"));
    await flush();
    const jobs = s.q.snapshot().jobs;
    expect(jobs[0]).toMatchObject({ state: "error", error: "boom" });
    expect(s.deps.rm).toHaveBeenCalledWith("/out/1.mp3.flac");
    expect(jobs[1].state).toBe("running");
    s.inferences[1].resolve();
    await flush();
    const done = s.events.filter((e) => e.type === "batch-done");
    expect(done.map((e) => e.payload)).toEqual([{ done: 1, failed: 1, canceled: 0 }]);
  });

  it("fails the job when addEnhancedTrack throws", async () => {
    const s = setup();
    s.deps.addEnhancedTrack.mockRejectedValueOnce(new Error("db down"));
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    s.inferences[0].resolve();
    await flush();
    expect(s.q.snapshot().jobs[0]).toMatchObject({ state: "error", error: "db down" });
    expect(s.deps.rm).toHaveBeenCalledWith("/out/1.mp3.flac");
    expect(s.q.snapshot().jobs[1].state).toBe("running");
  });

  it("cancels a running job: cancel handle, rm partial, canceled, next starts", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    const id = s.q.snapshot().jobs[0].id;
    s.q.cancel(id);
    await flush();
    expect(s.inferences[0].cancel).toHaveBeenCalledTimes(1);
    expect(s.deps.rm).toHaveBeenCalledWith("/out/1.mp3.flac");
    const jobs = s.q.snapshot().jobs;
    expect(jobs[0]).toMatchObject({ state: "canceled", error: null });
    expect(jobs[1].state).toBe("running");
    expect(s.inferences).toHaveLength(2);
  });

  it("cancel() with no id cancels queued and running jobs", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2), cand(3)]);
    s.q.start();
    await flush();
    s.q.cancel();
    await flush();
    expect(s.q.snapshot().jobs.map((j) => j.state)).toEqual(["canceled", "canceled", "canceled"]);
    expect(s.inferences).toHaveLength(1);
    const done = s.events.filter((e) => e.type === "batch-done");
    expect(done.map((e) => e.payload)).toEqual([{ done: 0, failed: 0, canceled: 3 }]);
  });

  it("retry requeues error/canceled jobs and start() runs them", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    s.q.start();
    await flush();
    s.inferences[0].reject(new Error("boom"));
    await flush();
    const id = s.q.snapshot().jobs[0].id;
    s.q.retry(id);
    expect(s.q.snapshot().jobs[0]).toMatchObject({ state: "queued", error: null, pct: 0 });
    s.q.start();
    await flush();
    expect(s.inferences).toHaveLength(2);
    s.inferences[1].resolve();
    await flush();
    expect(s.q.snapshot().jobs[0].state).toBe("done");
    // retry of a done job is ignored
    s.q.retry(id);
    expect(s.q.snapshot().jobs[0].state).toBe("done");
  });

  it("remove only affects queued jobs", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    const [a, b] = s.q.snapshot().jobs;
    s.q.remove(a.id);
    expect(s.q.snapshot().jobs).toHaveLength(2);
    s.q.remove(b.id);
    expect(s.q.snapshot().jobs.map((j) => j.id)).toEqual([a.id]);
  });

  it("balances power start/stop across success, error and cancel", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2), cand(3)]);
    s.q.start();
    await flush();
    expect(s.powerLog).toEqual(["start"]);
    s.inferences[0].resolve();
    await flush();
    // job 2 starts right after job 1 finishes; power stays on throughout
    expect(s.powerLog.filter((x) => x === "start").length).toBe(
      s.powerLog.filter((x) => x === "stop").length + 1,
    );
    s.inferences[1].reject(new Error("x"));
    await flush();
    s.q.cancel();
    await flush();
    expect(s.powerLog.filter((x) => x === "start")).toHaveLength(
      s.powerLog.filter((x) => x === "stop").length,
    );
    expect(s.powerLog.at(-1)).toBe("stop");
  });

  it("ETA is null before two ticks, then finite", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    s.q.start();
    await flush();
    s.tick(1000);
    s.inferences[0].onProgress(10);
    expect(s.q.snapshot().jobs[0].etaSec).toBeNull();
    expect(s.q.snapshot().etaSec).toBeNull();
    s.tick(2000);
    s.inferences[0].onProgress(20);
    const job = s.q.snapshot().jobs[0];
    // rates: 0.1 then 0.2 s/pct -> EMA 0.3*0.2 + 0.7*0.1 = 0.13; 80 pct left
    expect(job.etaSec).toBeCloseTo(80 * 0.13, 5);
    expect(s.q.snapshot().etaSec).toBeCloseTo(80 * 0.13, 5);
  });

  it("settles a job as error when uniqueOutputPath throws and carries on", async () => {
    const s = setup();
    s.deps.uniqueOutputPath.mockImplementationOnce(() => {
      throw new Error("fs probe failed");
    });
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    expect(s.q.snapshot().jobs[0]).toMatchObject({ state: "error", error: "fs probe failed" });
    expect(s.q.snapshot().jobs[1].state).toBe("running");
    s.inferences[0].resolve();
    await flush();
    const done = s.events.filter((e) => e.type === "batch-done");
    expect(done.map((e) => e.payload)).toEqual([{ done: 1, failed: 1, canceled: 0 }]);
    expect(s.powerLog.filter((x) => x === "start")).toHaveLength(
      s.powerLog.filter((x) => x === "stop").length,
    );
    expect(s.powerLog.at(-1)).toBe("stop");
  });

  it("settles a job as error when startInference throws synchronously", async () => {
    const s = setup();
    s.deps.startInference.mockImplementationOnce(() => {
      throw new Error("spawn failed");
    });
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    expect(s.q.snapshot().jobs[0]).toMatchObject({ state: "error", error: "spawn failed" });
    expect(s.deps.rm).toHaveBeenCalledWith("/out/1.mp3.flac");
    expect(s.q.snapshot().jobs[1].state).toBe("running");
    s.inferences[0].resolve();
    await flush();
    expect(s.events.filter((e) => e.type === "batch-done")).toHaveLength(1);
    expect(s.powerLog.at(-1)).toBe("stop");
  });

  it("errors all queued jobs and ends the batch when resolveOutput rejects", async () => {
    const s = setup();
    s.deps.resolveOutput.mockRejectedValueOnce(new Error("no folder"));
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    await flush();
    expect(s.q.snapshot().jobs.map((j) => [j.state, j.error])).toEqual([
      ["error", "no folder"],
      ["error", "no folder"],
    ]);
    expect(s.deps.startInference).not.toHaveBeenCalled();
    const done = s.events.filter((e) => e.type === "batch-done");
    expect(done.map((e) => e.payload)).toEqual([{ done: 0, failed: 2, canceled: 0 }]);
    expect(s.q.snapshot().running).toBe(false);
    expect(s.powerLog).toEqual([]);
  });

  it("ignores cancel for a job already committing its track, but cancel-all still cancels others", async () => {
    const s = setup();
    let finishAdd;
    s.deps.addEnhancedTrack.mockImplementationOnce(
      () => new Promise((res) => (finishAdd = () => res({ id: 99 }))),
    );
    s.q.setConcurrency(2);
    s.q.add([cand(1), cand(2), cand(3)]);
    s.q.start();
    await flush();
    s.inferences[0].resolve();
    await flush();
    const [a, b] = s.q.snapshot().jobs;
    s.q.cancel(a.id);
    expect(s.inferences[0].cancel).not.toHaveBeenCalled();
    expect(s.deps.rm).not.toHaveBeenCalled();
    s.q.cancel(); // all
    expect(s.inferences[0].cancel).not.toHaveBeenCalled();
    expect(s.inferences[1].cancel).toHaveBeenCalledTimes(1);
    finishAdd();
    await flush();
    expect(s.q.snapshot().jobs.map((j) => j.state)).toEqual(["done", "canceled", "canceled"]);
    expect(s.q.snapshot().jobs[0].newTrack).toEqual({ id: 99 });
    expect(b.id).not.toBe(a.id);
    expect(s.powerLog.at(-1)).toBe("stop");
  });

  it("start() twice does not double-run jobs", async () => {
    const s = setup();
    s.q.add([cand(1), cand(2)]);
    s.q.start();
    s.q.start();
    await flush();
    s.q.start();
    await flush();
    expect(s.inferences).toHaveLength(1);
    expect(s.deps.resolveOutput).toHaveBeenCalledTimes(1);
  });

  it("treats a rejection with err.canceled as canceled even without queue cancel", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    s.q.start();
    await flush();
    const e = new Error("killed");
    e.canceled = true;
    s.inferences[0].reject(e);
    await flush();
    expect(s.q.snapshot().jobs[0]).toMatchObject({ state: "canceled", error: null });
  });

  it("returns snapshot copies that cannot mutate internals", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    const snap = s.q.snapshot();
    snap.jobs[0].state = "done";
    snap.jobs.length = 0;
    expect(s.q.snapshot().jobs[0].state).toBe("queued");
  });
});

describe("enhanceQueue output safety", () => {
  // like the real uniqueOutputPath: honours the `exists` predicate
  const realisticUnique = (dir, input, exists = () => false) => {
    const base = input.split("/").pop().replace(/\.mp3$/, "");
    let c = `${dir}/${base}_reconstructed.flac`;
    for (let n = 2; exists(c); n++) c = `${dir}/${base}_reconstructed (${n}).flac`;
    return c;
  };

  it("keeps sizeBytes on the job", () => {
    const s = setup();
    const [job] = s.q.add([cand(1)]);
    expect(job.sizeBytes).toBe(1000);
  });

  it("gives concurrent jobs with the same base name distinct output paths", async () => {
    const s = setup();
    s.deps.uniqueOutputPath.mockImplementation(realisticUnique);
    s.q.setConcurrency(2);
    s.q.add([
      { ...cand(1), inputPath: "/a/01 Intro.mp3" },
      { ...cand(2), inputPath: "/b/01 Intro.mp3" },
    ]);
    s.q.start();
    await flush();
    const outs = s.inferences.map((i) => i.args.output);
    expect(outs).toHaveLength(2);
    expect(new Set(outs).size).toBe(2);
  });

  it("releases a reserved path once the job settles", async () => {
    const s = setup();
    s.deps.uniqueOutputPath.mockImplementation(realisticUnique);
    s.q.add([{ ...cand(1), inputPath: "/a/x.mp3" }, { ...cand(2), inputPath: "/b/x.mp3" }]);
    s.q.start();
    await flush();
    s.inferences[0].reject(new Error("boom"));
    await flush();
    // the failed job's path is free again: the second job (sequential) was handed a fresh one,
    // and a retry of the first reuses the original name
    s.q.retry(s.q.snapshot().jobs[0].id);
    s.inferences[1].resolve();
    await flush();
    expect(s.inferences[2].args.output).toBe("/out/x_reconstructed.flac");
  });

  it("deletes a canceled job's partial output only after the process has exited", async () => {
    const s = setup();
    s.q.add([cand(1)]);
    s.q.start();
    await flush();
    s.inferences[0].cancel.mockImplementation(() => {}); // kill is async: promise not settled yet
    s.q.cancel();
    await flush();
    expect(s.deps.rm).not.toHaveBeenCalled();
    const e = new Error("canceled");
    e.canceled = true;
    s.inferences[0].reject(e);
    await flush();
    expect(s.deps.rm).toHaveBeenCalledWith("/out/1.mp3.flac");
  });

  it("does not let a retry reuse the path of a canceled job until its file is gone", async () => {
    const s = setup();
    s.deps.uniqueOutputPath.mockImplementation(realisticUnique);
    s.q.add([{ ...cand(1), inputPath: "/a/x.mp3" }]);
    s.q.start();
    await flush();
    s.inferences[0].cancel.mockImplementation(() => {});
    s.q.cancel();
    s.q.retry(s.q.snapshot().jobs[0].id);
    s.q.start();
    await flush();
    expect(s.inferences[1].args.output).toBe("/out/x_reconstructed (2).flac");
  });

  it("infers into a temp file and moves it into place before registering", async () => {
    const s = setup();
    const order = [];
    s.deps.tempPath = vi.fn((final) => `/tmp/part-${final.split("/").pop()}`);
    s.deps.moveFile = vi.fn(async (a, b) => {
      order.push(["move", a, b]);
    });
    s.deps.addEnhancedTrack.mockImplementation(async ({ flacPath }) => {
      order.push(["add", flacPath]);
      return { id: 1 };
    });
    const q = createEnhanceQueue(s.deps);
    q.add([cand(1)]);
    q.start();
    await flush();
    expect(s.inferences[0].args.output).toBe("/tmp/part-1.mp3.flac");
    s.inferences[0].resolve();
    await flush();
    expect(order).toEqual([
      ["move", "/tmp/part-1.mp3.flac", "/out/1.mp3.flac"],
      ["add", "/out/1.mp3.flac"],
    ]);
    expect(q.snapshot().jobs[0].state).toBe("done");
  });

  it("removes the temp file when inference fails", async () => {
    const s = setup();
    s.deps.tempPath = (final) => `/tmp/part-${final.split("/").pop()}`;
    s.deps.moveFile = vi.fn();
    const q = createEnhanceQueue(s.deps);
    q.add([cand(1)]);
    q.start();
    await flush();
    s.inferences[0].reject(new Error("boom"));
    await flush();
    expect(s.deps.rm).toHaveBeenCalledWith("/tmp/part-1.mp3.flac");
    expect(s.deps.moveFile).not.toHaveBeenCalled();
  });
});
