import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import EnhanceQueueRow from "./EnhanceQueueRow.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const job = (o = {}) => ({
  id: "job-1", title: "Song", artist: "Artist", state: "queued", pct: 0, etaSec: null, error: null, ...o,
})
const mountRow = (j) => mount(EnhanceQueueRow, { props: { job: j }, global: { plugins: [i18n] } })
const actions = (w) => w.findAll("[data-action]").map((b) => b.attributes("data-action"))

describe("EnhanceQueueRow", () => {
  it("queued: cancel + remove", () => {
    const w = mountRow(job({ sizeBytes: 3 * 1024 * 1024 }))
    expect(w.text()).toContain("Song")
    expect(w.text()).toContain("Artist")
    expect(w.text()).toContain("3.0 MB")
    expect(w.text()).toContain("Queued")
    expect(actions(w)).toEqual(["cancel", "remove"])
  })

  it("running: progress, ETA, cancel only", () => {
    const w = mountRow(job({ state: "running", pct: 42, etaSec: 75 }))
    const bar = w.find('[role="progressbar"]')
    expect(bar.attributes("aria-valuenow")).toBe("42")
    expect(w.text()).toContain("1:15")
    expect(actions(w)).toEqual(["cancel"])
  })

  it("running with unknown ETA shows a dash", () => {
    const w = mountRow(job({ state: "running", pct: 5 }))
    expect(w.text()).toContain("—")
  })

  it("error: message and retry", () => {
    const w = mountRow(job({ state: "error", error: "boom" }))
    expect(w.text()).toContain("boom")
    expect(w.text()).toContain("Failed")
    expect(actions(w)).toEqual(["retry"])
  })

  it("canceled: retry", () => {
    expect(actions(mountRow(job({ state: "canceled" })))).toEqual(["retry"])
  })

  it("done: no actions", () => {
    expect(actions(mountRow(job({ state: "done", pct: 100 })))).toEqual([])
  })

  it("emits cancel, retry, remove with the job id", async () => {
    let w = mountRow(job())
    await w.find('[data-action="cancel"]').trigger("click")
    await w.find('[data-action="remove"]').trigger("click")
    expect(w.emitted("cancel")[0]).toEqual(["job-1"])
    expect(w.emitted("remove")[0]).toEqual(["job-1"])
    w = mountRow(job({ state: "error" }))
    await w.find('[data-action="retry"]').trigger("click")
    expect(w.emitted("retry")[0]).toEqual(["job-1"])
  })
})
