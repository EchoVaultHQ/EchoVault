import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { useSourcesStore } from "../store/sources.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import TrackList from "./TrackList.vue"

const tracks = [
  { id: 1, title: "Local", file_path: "/m/a.mp3" },
  { id: 2, title: "Remote", file_path: "server://2/b" },
]

beforeEach(() => setActivePinia(createPinia()))

describe("TrackList with server songs", () => {
  it("badges server rows and dims them while their server is unreachable", async () => {
    window.api.servers = { list: vi.fn(async () => [{ id: 2, status: "offline" }]), onStatus: vi.fn() }
    await useSourcesStore().load()
    const wrapper = mountWithPlugins(TrackList, { props: { tracks, formatDuration: () => "0:00" } })
    await flushPromises()
    const rows = wrapper.findAll("tr.track-row")
    expect(rows.map((r) => r.find(".server-badge").exists())).toEqual([false, true])
    expect(rows.map((r) => r.classes("offline"))).toEqual([false, true])
    delete window.api.servers
  })

  it("never offers to enhance a server song", () => {
    expect(getEnhanceEligibility({ file_path: "server://2/x.mp3" })).toEqual({ ok: false, reason: "streaming" })
  })
})
