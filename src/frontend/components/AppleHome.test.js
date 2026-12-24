// @vitest-environment jsdom
import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import en from "../../locales/en.json"
import AppleHome from "./AppleHome.vue"

const album = (id) => ({ id, type: "albums", name: `Album ${id}` })

describe("AppleHome.vue", () => {
  it("features the last played item, ranks album charts and drops dead cards", async () => {
    const wrapper = mount(AppleHome, {
      props: {
        shelves: [
          { id: "recent-played", title: "Recently Played", items: [{ id: "ra.1", type: "stations" }, album("a"), album("b")] },
          { id: "chart-albums-most-played", title: "Top Albums", items: [album("c")] },
        ],
      },
      global: { plugins: [createI18n({ legacy: false, locale: "en", messages: { en } })] },
    })
    expect(wrapper.find(".spot-title").text()).toBe("Album a")
    expect(wrapper.findAll(".row-title").map((n) => n.text())).toEqual(["Album b", "Album c"])
    expect(wrapper.find(".rank").text()).toBe("1")
    await wrapper.find(".row-play").trigger("click")
    expect(wrapper.emitted("play")[0][0].id).toBe("b")
    expect(wrapper.emitted("open")).toBeUndefined()
  })
})
