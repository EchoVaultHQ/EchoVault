import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import SongList from "./SongList.vue"

const player = { currentTrack: null, clearQueue: vi.fn(), playQueue: vi.fn(async () => {}) }
vi.mock("../../store/player.js", () => ({ usePlayerStore: () => player }))

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const song = (n) => ({ file_path: `/m/${n}.flac`, artist: "A", album: "B", title: n })

describe("SongList", () => {
  it("gives every source's cover an address the app can load", () => {
    const wrapper = mount(SongList, {
      props: {
        title: "Canada",
        source: "map",
        tracks: [
          { ...song("1"), source: "apple", cover: "/data/apple/covers/a.jpg" },
          { ...song("2"), source: "youtube", cover: "https://i.ytimg.com/b.jpg" },
          { ...song("3"), cover: "/data/covers/c.jpg" },
        ],
      },
      global: { plugins: [i18n], stubs: { TrackList: true } },
    })
    const covers = wrapper.findComponent({ name: "TrackList" }).props("tracks").map((t) => t.coverDataUrl)
    expect(covers[0]).toMatch(/^echovault:.*a\.jpg$/)
    expect(covers[1]).toBe("https://i.ytimg.com/b.jpg")
    expect(covers[2]).toMatch(/^echovault:.*c\.jpg$/)
  })

  it("plays nothing until a song or Play all is chosen", async () => {
    const wrapper = mount(SongList, {
      props: { title: "Pop", source: "stats", tracks: [song("2"), song("1")] },
      global: { plugins: [i18n], stubs: { TrackList: true } },
    })
    expect(player.playQueue).not.toHaveBeenCalled()
    wrapper.findComponent({ name: "TrackList" }).vm.$emit("select", song("2"))
    await flushPromises()
    expect(player.playQueue.mock.calls[0][0].map((s) => s.title)).toEqual(["1", "2"])
    expect(player.playQueue.mock.calls[0][1]).toBe(1)
  })
})
