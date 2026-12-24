import "../store/player.audio-mocks.js"
import { describe, it, expect } from "vitest"
import { mount } from "@vue/test-utils"
import { createPinia } from "pinia"
import { createI18n } from "vue-i18n"
import AppleTrackList from "./AppleTrackList.vue"
import en from "../../locales/en.json"

describe("AppleTrackList", () => {
  it("keeps one row per entry when a playlist holds the same song twice", async () => {
    // "a" appears twice, as two separate entries
    const tracks = ["a", "b", "c", "a", "d"].map((id) => ({ apple_id: id, title: id }))
    const wrapper = mount(AppleTrackList, {
      props: { tracks, numbered: true },
      global: { plugins: [createPinia(), createI18n({ legacy: false, locale: "en", messages: { en } })] },
    })
    const rows = () => wrapper.findAll(".row").map((r) => `${r.find(".index-number").text()}${r.find(".title").text()}`)

    for (const list of [[...tracks].reverse(), tracks, [...tracks].reverse()]) {
      await wrapper.setProps({ tracks: list })
      expect(rows()).toEqual(list.map((t, i) => `${i + 1}${t.title}`))
    }
  })
})
