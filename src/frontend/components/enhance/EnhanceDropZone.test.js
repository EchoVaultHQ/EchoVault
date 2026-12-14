import { describe, it, expect, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import EnhanceDropZone from "./EnhanceDropZone.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
let wrapper

function mountZone(props = {}) {
  wrapper = mount(EnhanceDropZone, { props, global: { plugins: [i18n] }, attachTo: document.body })
  return wrapper
}

function fire(type, files = []) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  ev.dataTransfer = { types: ["Files"], files }
  window.dispatchEvent(ev)
  return ev
}

afterEach(() => wrapper?.unmount())

describe("EnhanceDropZone", () => {
  it("emits files on drop", async () => {
    const w = mountZone()
    const f = new File(["x"], "a.mp3")
    fire("dragenter")
    const ev = fire("drop", [f])
    expect(ev.defaultPrevented).toBe(true)
    expect(w.emitted("files")[0][0]).toEqual([f])
  })

  it("ignores drops when disabled", () => {
    const w = mountZone({ disabled: true })
    fire("drop", [new File(["x"], "a.mp3")])
    expect(w.emitted("files")).toBeUndefined()
  })

  it("tracks dragenter/leave with a counter", async () => {
    const w = mountZone()
    fire("dragenter")
    fire("dragenter")
    await w.vm.$nextTick()
    expect(w.attributes("data-dragover")).toBeDefined()
    fire("dragleave")
    await w.vm.$nextTick()
    expect(w.attributes("data-dragover")).toBeDefined()
    fire("dragleave")
    await w.vm.$nextTick()
    expect(w.attributes("data-dragover")).toBeUndefined()
  })

  it("ignores drags without files", async () => {
    const w = mountZone()
    const ev = new Event("dragenter", { bubbles: true })
    ev.dataTransfer = { types: ["text/plain"], files: [] }
    window.dispatchEvent(ev)
    await w.vm.$nextTick()
    expect(w.attributes("data-dragover")).toBeUndefined()
  })

  it("is a plain group whose three buttons are the keyboard path (no nested interactive role)", () => {
    const w = mountZone()
    expect(w.attributes("role")).toBe("group")
    expect(w.attributes("tabindex")).toBeUndefined()
    expect(w.findAll("button")).toHaveLength(3)
  })

  it("emits pick, folder and library from the action buttons", async () => {
    const w = mountZone()
    const btns = w.findAll("button")
    await btns[0].trigger("click")
    await btns[1].trigger("click")
    await btns[2].trigger("click")
    expect(w.emitted("pick")).toHaveLength(1)
    expect(w.emitted("folder")).toHaveLength(1)
    expect(w.emitted("library")).toHaveLength(1)
  })

  it("removes window listeners on unmount", () => {
    const w = mountZone()
    w.unmount()
    const ev = fire("drop", [new File(["x"], "a.mp3")])
    expect(ev.defaultPrevented).toBe(false)
    wrapper = null
  })
})
