import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import MapView from "./MapView.vue"

// the real store needs WebAudio
vi.mock("../../store/player.js", () => ({
  usePlayerStore: () => ({ currentTrack: { file_path: "youtube://x", artist: "Ed Sheeran", title: "Shivers" } }),
}))

vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/insights", query: {} }), useRouter: () => ({}) }))

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })

describe("MapView", () => {
  it("shows where a streamed song is from once the lookup answers", async () => {
    let update
    window.api.analytics.onUpdated = vi.fn((cb) => ((update = cb), () => {}))
    window.api.analytics.libraryStatus.mockResolvedValue({ countries: {}, artists: 0, checked: 0, tagsLeft: 0, lookupEnabled: true })
    window.api.analytics.artistCountry.mockResolvedValue({ name: "Ed Sheeran", country: null, checked: false })

    const wrapper = mount(MapView, { global: { plugins: [i18n], stubs: { SongList: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain("Finding where Ed Sheeran is from")

    window.api.analytics.artistCountry.mockResolvedValue({ name: "Ed Sheeran", country: "GB", checked: true })
    update()
    await flushPromises()
    expect(wrapper.text()).toContain("United Kingdom")
  })
})
