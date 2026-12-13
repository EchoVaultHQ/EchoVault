import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import EnhanceEngineCard from "./EnhanceEngineCard.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const mountIt = (props) =>
  mount(EnhanceEngineCard, { props: { totalBytes: 200 * 1024 * 1024, ...props }, global: { plugins: [i18n] } })

describe("EnhanceEngineCard", () => {
  it("missing: explains the download and emits download", async () => {
    const w = mountIt({ state: "missing" })
    expect(w.attributes("data-state")).toBe("missing")
    expect(w.text()).toContain("200 MB")
    await w.find('[data-action="download"]').trigger("click")
    expect(w.emitted("download")).toHaveLength(1)
  })

  it("downloading: shows a determinate bar with the percentage", () => {
    const w = mountIt({ state: "downloading", pct: 42.4, message: "model.onnx" })
    const bar = w.find('[role="progressbar"]')
    expect(bar.attributes("aria-valuenow")).toBe("42")
    expect(w.text()).toContain("model.onnx")
    expect(w.find('[data-action="download"]').exists()).toBe(false)
  })

  it("downloading without a percentage is indeterminate", () => {
    const w = mountIt({ state: "downloading", pct: null })
    expect(w.find('[role="progressbar"]').attributes("aria-busy")).toBe("true")
  })

  it.each(["ready", "unsupported", "checking"])("%s renders with no download button", (state) => {
    const w = mountIt({ state })
    expect(w.attributes("data-state")).toBe(state)
    expect(w.find('[data-action="download"]').exists()).toBe(false)
    expect(w.find(".title").text().length).toBeGreaterThan(0)
  })

  it("error: says the download failed, keeps the queue, and retries", async () => {
    const w = mountIt({ state: "error" })
    expect(w.attributes("data-state")).toBe("error")
    expect(w.text()).toContain("Couldn't set up the engine")
    expect(w.text()).toContain("queue is kept")
    await w.find('[data-action="download"]').trigger("click")
    expect(w.emitted("download")).toHaveLength(1)
  })

  it("downloading: the bar has an accessible name and value text", () => {
    const w = mountIt({ state: "downloading", pct: 40 })
    const bar = w.find('[role="progressbar"]')
    expect(bar.attributes("aria-label")).toBeTruthy()
    expect(bar.attributes("aria-valuetext")).toBe("40%")
  })
})
