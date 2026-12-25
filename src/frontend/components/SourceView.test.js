import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import SourceView from "./SourceView.vue"

const tracks = [{ id: 1, title: "One", artist: "Ar", artist_id: 7, album: "Al", duration: 10, file_path: "server://2/a" }]

async function mount(path) {
  const router = createTestRouter([{ path: "/source/:id", component: SourceView }, { path: "/:p(.*)*", component: { template: "<div/>" } }])
  router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(SourceView, { router, global: undefined })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  setActivePinia(createPinia())
  window.api.servers = { list: vi.fn(async () => [{ id: 2, type: "navidrome", name: "Home box", status: "ok" }]), onStatus: vi.fn(), sync: vi.fn() }
  window.api.getSourceTracks = vi.fn(async () => tracks)
})

describe("SourceView", () => {
  it("shows one source with its songs and a way to sync", async () => {
    const { wrapper } = await mount("/source/2")
    expect(window.api.getSourceTracks).toHaveBeenCalledWith("2")
    expect(wrapper.text()).toContain("Home box")
    expect(wrapper.text()).toContain("1 songs")
    expect(wrapper.text()).toContain("One")
    await wrapper.findAll("button").find((b) => b.text() === "Sync now").trigger("click")
    expect(window.api.servers.sync).toHaveBeenCalledWith(2)
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(["Songs", "Albums", "Artists"])
  })

  it("has no sync for local files", async () => {
    const { wrapper } = await mount("/source/local")
    expect(wrapper.text()).toContain("Local files")
    expect(wrapper.text()).not.toContain("Sync now")
  })
})
