import { describe, it, expect, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import Select from "./Select.vue"

const options = [
  { value: "name", label: "Name" },
  { value: "tracks", label: "Most tracks" },
  { value: "recent", label: "Recently added" },
  { value: "off", label: "Unavailable", disabled: true },
]

const mounted = []
const mountSelect = (props = {}, attrs = {}) => {
  const w = mount(Select, { props: { modelValue: "name", options, ariaLabel: "Sort", ...props }, attrs, attachTo: document.body })
  mounted.push(w)
  return w
}

const menu = () => document.body.querySelector('[role="listbox"]')
const items = () => [...document.body.querySelectorAll('[role="option"]')]

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
})

describe("ui/Select", () => {
  it("shows the selected label on a combobox button, named and collapsed", () => {
    const w = mountSelect({ modelValue: "tracks" })
    const btn = w.find("button")
    expect(btn.text()).toBe("Most tracks")
    expect(btn.attributes("role")).toBe("combobox")
    expect(btn.attributes("aria-label")).toBe("Sort")
    expect(btn.attributes("aria-expanded")).toBe("false")
    expect(menu()).toBeNull()
  })

  it("opens a styled listbox (not a native select) with the current option marked", async () => {
    const w = mountSelect()
    expect(w.find("select").exists()).toBe(false)
    await w.find("button").trigger("click")
    expect(w.find("button").attributes("aria-expanded")).toBe("true")
    expect(menu()).not.toBeNull()
    expect(items().map((o) => o.textContent.trim())).toEqual(["Name", "Most tracks", "Recently added", "Unavailable"])
    expect(items()[0].getAttribute("aria-selected")).toBe("true")
    expect(items()[1].getAttribute("aria-selected")).toBe("false")
  })

  it("picking an option emits update:modelValue and change, then closes", async () => {
    const w = mountSelect()
    await w.find("button").trigger("click")
    items()[1].click()
    await w.vm.$nextTick()
    expect(w.emitted("update:modelValue")[0]).toEqual(["tracks"])
    expect(w.emitted("change")[0]).toEqual(["tracks"])
    expect(menu()).toBeNull()
  })

  it("choosing the current option does not emit", async () => {
    const w = mountSelect()
    await w.find("button").trigger("click")
    items()[0].click()
    expect(w.emitted("update:modelValue")).toBeUndefined()
  })

  it("does not let a disabled option be chosen", async () => {
    const w = mountSelect()
    await w.find("button").trigger("click")
    items()[3].click()
    expect(w.emitted("update:modelValue")).toBeUndefined()
    expect(menu()).not.toBeNull()
  })

  it("matches numeric values against string ones", () => {
    const w = mountSelect({ modelValue: 3, options: [{ value: "", label: "None" }, { value: 3, label: "Fav" }] })
    expect(w.find("button").text()).toBe("Fav")
  })

  it("keyboard: arrows move, Enter picks, Escape closes and refocuses the button", async () => {
    const w = mountSelect()
    const btn = w.find("button")
    btn.element.focus()
    await btn.trigger("keydown", { key: "ArrowDown" })
    expect(menu()).not.toBeNull()
    await btn.trigger("keydown", { key: "ArrowDown" })
    expect(btn.attributes("aria-activedescendant")).toBe(items()[1].id)
    await btn.trigger("keydown", { key: "Enter" })
    expect(w.emitted("update:modelValue")[0]).toEqual(["tracks"])

    await btn.trigger("keydown", { key: "ArrowDown" })
    await btn.trigger("keydown", { key: "Escape" })
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(btn.element)
  })

  it("arrow navigation skips disabled options and wraps", async () => {
    const w = mountSelect({ modelValue: "recent" })
    const btn = w.find("button")
    await btn.trigger("click")
    await btn.trigger("keydown", { key: "ArrowDown" }) // past the disabled one, wraps to the first
    expect(btn.attributes("aria-activedescendant")).toBe(items()[0].id)
    await btn.trigger("keydown", { key: "End" })
    expect(btn.attributes("aria-activedescendant")).toBe(items()[2].id)
  })

  it("type-ahead jumps to a matching option", async () => {
    const w = mountSelect()
    const btn = w.find("button")
    await btn.trigger("click")
    await btn.trigger("keydown", { key: "r" })
    expect(btn.attributes("aria-activedescendant")).toBe(items()[2].id)
  })

  it("closes on an outside mousedown", async () => {
    const w = mountSelect()
    await w.find("button").trigger("click")
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await w.vm.$nextTick()
    expect(menu()).toBeNull()
  })

  it("a second click on the button closes it", async () => {
    const w = mountSelect()
    await w.find("button").trigger("click")
    await w.find("button").trigger("click")
    expect(menu()).toBeNull()
  })

  it("is inert when disabled", async () => {
    const w = mountSelect({ disabled: true })
    expect(w.find("button").attributes("disabled")).toBeDefined()
    await w.find("button").trigger("click")
    expect(menu()).toBeNull()
  })

  it("puts id and data attributes on the button and the class on the wrapper", () => {
    const w = mountSelect({}, { id: "x", "data-field": "sort", class: "wide" })
    expect(w.find("button").attributes("id")).toBe("x")
    expect(w.find("button").attributes("data-field")).toBe("sort")
    expect(w.classes()).toContain("wide")
  })
})
