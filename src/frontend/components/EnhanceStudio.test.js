import { describe, it, expect, beforeEach, vi } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import { setActivePinia, createPinia } from "pinia"
import en from "../../locales/en.json"
import EnhanceStudio from "./EnhanceStudio.vue"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"

vi.mock("../store/player.js", () => ({
  usePlayerStore: () => ({ currentTime: 0, currentTrack: null, playTrack: vi.fn(), setTrack: vi.fn(), seekTo: vi.fn() }),
}))

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const job = (o = {}) => ({ id: "j" + Math.random(), state: "queued", title: "Song", artist: "Art", pct: 0, ...o })

async function mountPage(setup) {
  const store = useEnhanceQueueStore()
  vi.spyOn(store, "init").mockResolvedValue()
  vi.spyOn(store, "start").mockResolvedValue()
  vi.spyOn(store, "downloadEngine").mockResolvedValue({ success: true })
  store.engine.checked = true
  setup?.(store)
  const w = mount(EnhanceStudio, { global: { plugins: [i18n] } })
  await flushPromises()
  return { w, store }
}
const startBtn = (w) => w.find('[data-action="start"]')

describe("EnhanceStudio", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    window.api.getPlaylists.mockResolvedValue([])
    window.api.getTracks.mockResolvedValue([])
  })

  it("re-checks the engine status every time the page mounts", async () => {
    const refresh = vi.fn().mockResolvedValue()
    await mountPage((store) => {
      store.refreshEngine = refresh
    })
    expect(refresh).toHaveBeenCalled()
  })

  it("Start is disabled with an empty queue", async () => {
    const { w } = await mountPage((s) => { s.engine.ready = true })
    expect(startBtn(w).attributes("disabled")).toBeDefined()
  })

  it("Start is disabled and the unsupported message shown when supported is false, queue still listed", async () => {
    const { w } = await mountPage((s) => {
      s.engine.supported = false
      s.jobs = [job()]
    })
    expect(startBtn(w).attributes("disabled")).toBeDefined()
    expect(w.text()).toContain("Enhancement isn't available on this platform yet")
    expect(w.findAll("li.queue-row")).toHaveLength(1)
    expect(w.find(".drop-zone").attributes("aria-disabled")).toBeUndefined()
  })

  it("Start calls store.start() with a queued job", async () => {
    const { w, store } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [job()]
    })
    expect(w.text()).toContain("1 queued")
    await startBtn(w).trigger("click")
    expect(store.start).toHaveBeenCalled()
  })

  it("Start is disabled while running", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.running = true
      s.overallPct = 40
      s.jobs = [job(), job({ state: "running" })]
    })
    expect(startBtn(w).attributes("disabled")).toBeDefined()
    expect(w.text()).toContain("40% overall")
  })

  it("shows the download card with size when the engine is missing", async () => {
    const { w, store } = await mountPage((s) => {
      s.engine.ready = false
      s.engine.totalBytes = 50 * 1024 * 1024
    })
    expect(w.text()).toContain("not installed")
    expect(w.text()).toContain("50 MB")
    await w.find('[data-action="download"]').trigger("click")
    expect(store.downloadEngine).toHaveBeenCalled()
    expect(store.start).not.toHaveBeenCalled()
  })

  it("renders results only for done jobs", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [
        job({ state: "done", title: "Finished One", inputPath: "/a.mp3", outputPath: "/a.flac", newTrack: { id: 1, file_path: "/a.flac" } }),
        job({ title: "Waiting" }),
      ]
    })
    // Finished is open by default, and the done job is not repeated in the Queue
    expect(w.findAll("[data-result]")).toHaveLength(1)
    expect(w.findAll("li.queue-row")).toHaveLength(1)
    expect(w.find("[data-result]").text()).toContain("Finished One")
  })

  it("renders rejected inputs with localized reasons and dismisses them", async () => {
    const { w, store } = await mountPage((s) => {
      s.engine.ready = true
      s.rejected = [{ path: "/x/song.flac", reason: "lossless" }, { path: "/x/y.wav", reason: "weird" }]
    })
    const panel = w.find('[data-testid="rejected"]')
    expect(panel.text()).toContain("song.flac")
    expect(panel.text()).toContain("Already lossless - nothing to enhance")
    await w.find('[data-action="dismiss-rejected"]').trigger("click")
    expect(store.rejected).toEqual([])
    expect(w.find('[data-testid="rejected"]').exists()).toBe(false)
  })

  it("Cancel all cancels with no job id", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [job()]
    })
    await w.find('[data-action="cancel-all"]').trigger("click")
    expect(window.api.enhanceQueueCancel).toHaveBeenCalledTimes(1)
    expect(window.api.enhanceQueueCancel.mock.calls[0]).toEqual([])
  })

  it("From library opens the picker", async () => {
    const { w } = await mountPage((s) => { s.engine.ready = true })
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    const btn = w.findAll("button").find((b) => b.text() === "From library")
    await btn.trigger("click")
    await flushPromises()
    expect(w.find('[role="dialog"]').exists()).toBe(true)
  })

  it("collapses the ready engine into one line instead of a card", async () => {
    const { w } = await mountPage((s) => { s.engine.ready = true })
    expect(w.find('[data-testid="engine"]').exists()).toBe(false)
    expect(w.find('[data-testid="engine-ready"]').text()).toContain("Engine ready")
  })

  it("shows a retryable error card when the engine download failed", async () => {
    const { w, store } = await mountPage((s) => {
      s.engine.ready = false
      s.engine.error = "getaddrinfo ENOTFOUND github.com"
    })
    expect(w.find('[data-testid="engine"]').attributes("data-state")).toBe("error")
    await w.find('[data-action="download"]').trigger("click")
    expect(store.downloadEngine).toHaveBeenCalled()
  })

  it("keeps settings behind a disclosure with a one-line summary", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.outputDir = "/music/out"
      s.concurrency = 2
    })
    expect(w.find(".output-bar").exists()).toBe(false)
    expect(w.find(".settings-sum").text()).toContain("out")
    await w.find('[data-action="toggle-settings"]').trigger("click")
    expect(w.find(".output-bar").exists()).toBe(true)
  })

  it("does not render the decorative shader", async () => {
    const { w } = await mountPage((s) => { s.engine.ready = true })
    expect(w.find(".shader-bg, canvas.shader").exists()).toBe(false)
    expect(w.find(".glow-hero").exists()).toBe(false)
  })

  it("offers Retry failed with a count and retries every failed job", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [job({ id: "a", state: "error", error: "x" }), job({ id: "b", state: "error", error: "y" })]
    })
    const btn = w.find('[data-action="retry-failed"]')
    expect(btn.text()).toContain("(2)")
    await btn.trigger("click")
    await flushPromises()
    expect(window.api.enhanceQueueRetry).toHaveBeenCalledTimes(2)
  })

  it("Cancel all shows an Undo toast that retries the cancelled jobs", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [job({ id: "a" }), job({ id: "b", state: "running" })]
    })
    const seen = []
    document.addEventListener("show-toast", (e) => seen.push(e.detail), { once: true })
    await w.find('[data-action="cancel-all"]').trigger("click")
    await flushPromises()
    expect(seen[0].message).toContain("Canceled 2 jobs")
    await seen[0].action.handler()
    expect(window.api.enhanceQueueRetry).toHaveBeenCalledWith("a")
    expect(window.api.enhanceQueueRetry).toHaveBeenCalledWith("b")
  })

  it("renders a batch-level skip as a plain line, not a nameless row", async () => {
    const { w } = await mountPage((s) => {
      s.engine.ready = true
      s.rejected = [{ name: "Albums", reason: "truncated" }, { path: "/x/a.flac", reason: "lossless" }]
    })
    const panel = w.find('[data-testid="rejected"]')
    expect(panel.find(".rejected-batch").text()).toContain("more than 500")
    expect(panel.findAll(".rejected-list li")).toHaveLength(1)
  })

  it("announces progress politely and finishes with a summary", async () => {
    const { w, store } = await mountPage((s) => {
      s.engine.ready = true
      s.jobs = [job({ id: "a", state: "running" }), job({ id: "b" })]
      s.running = true
    })
    store.jobs[0].state = "done"
    await flushPromises()
    expect(w.find('[data-testid="status"]').text()).toContain("Enhancing 1 of")
    store.running = false
    await flushPromises()
    expect(w.find('[data-testid="status"]').text()).toContain("Finished: 1 done")
    expect(w.find('[data-testid="status"]').attributes("aria-live")).toBe("polite")
  })
})
