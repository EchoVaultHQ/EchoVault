import { describe, it, expect, beforeEach, vi } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import { setActivePinia, createPinia } from "pinia"
import en from "../../../locales/en.json"
import EnhanceResults from "./EnhanceResults.vue"
import { usePlaylistPickerStore } from "../../store/playlistPicker.js"

const holder = vi.hoisted(() => ({}))
vi.mock("../../store/player.js", async () => {
  const { reactive } = await import("vue")
  // reactive like the real store; playTrack deliberately does not touch currentTrack
  holder.player = reactive({
    currentTime: 42,
    currentTrack: { file_path: "/out/a_reconstructed.flac" },
    playTrack: vi.fn(),
    setTrack: vi.fn(),
    seekTo: vi.fn(),
  })
  return { usePlayerStore: () => holder.player }
})
const player = holder.player

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
const done = (o = {}) => ({
  id: "j1",
  state: "done",
  title: "Song",
  artist: "Artist",
  inputPath: "/in/a.mp3",
  outputPath: "/out/a_reconstructed.flac",
  newTrack: { id: 9, title: "Song (Enhanced)", file_path: "/out/a_reconstructed.flac", cover: "/c/1.jpg" },
  ...o,
})
const mountIt = (jobs, defaultOpen = true) =>
  mount(EnhanceResults, { props: { jobs, defaultOpen }, global: { plugins: [i18n] } })

// the A/B control is two segments; the pressed one is the side currently playing
const pressed = (w) => w.find('[data-action="ab"][aria-pressed="true"]')
const abLabel = (w) => pressed(w).text()
const clickAB = (w) => w.find('[data-action="ab"][aria-pressed="false"]').trigger("click")

describe("EnhanceResults", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    player.currentTime = 42
    player.playTrack.mockResolvedValue(true)
    player.currentTrack = { file_path: "/out/a_reconstructed.flac" }
    window.api.getFileSize.mockResolvedValue(1234)
  })

  it("renders only done jobs", () => {
    const w = mountIt([done(), done({ id: "j2", state: "running", title: "Other" }), done({ id: "j3", state: "error", title: "Bad" })])
    expect(w.findAll("[data-result]")).toHaveLength(1)
    expect(w.text()).not.toContain("Other")
  })

  it("renders nothing when there are no done jobs", () => {
    const w = mountIt([done({ state: "queued" })])
    expect(w.find("[data-result]").exists()).toBe(false)
  })

  it("is collapsed by default, shows the count, and toggles open and closed", async () => {
    const w = mountIt([done(), done({ id: "j2", title: "Two" })], false)
    const toggle = w.find('[data-action="toggle-results"]')
    expect(toggle.attributes("aria-expanded")).toBe("false")
    expect(toggle.text()).toContain("2")
    expect(w.find("[data-result]").exists()).toBe(false)
    await toggle.trigger("click")
    expect(toggle.attributes("aria-expanded")).toBe("true")
    expect(w.findAll("[data-result]")).toHaveLength(2)
    await toggle.trigger("click")
    expect(w.find("[data-result]").exists()).toBe(false)
  })

  it("play starts the enhanced track", async () => {
    const w = mountIt([done()])
    await w.find('[data-action="play"]').trigger("click")
    expect(player.setTrack).toHaveBeenCalledWith(expect.objectContaining({ file_path: "/out/a_reconstructed.flac" }))
  })

  it("A/B toggle swaps to the original, restores position, and flips the label", async () => {
    const w = mountIt([done()])
    expect(abLabel(w)).toContain("Enhanced")
    await clickAB(w)
    await flushPromises()
    expect(player.playTrack).toHaveBeenCalledWith("/in/a.mp3")
    expect(player.seekTo).toHaveBeenCalledWith(42)
    expect(player.playTrack.mock.invocationCallOrder[0]).toBeLessThan(player.seekTo.mock.invocationCallOrder[0])
    expect(abLabel(w)).toContain("Original")

    player.currentTime = 7
    await clickAB(w)
    await flushPromises()
    expect(player.playTrack).toHaveBeenLastCalledWith("/out/a_reconstructed.flac")
    expect(player.seekTo).toHaveBeenLastCalledWith(7)
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("reverts the label and does not seek when the other file can't be played", async () => {
    player.playTrack.mockResolvedValue(false)
    const w = mountIt([done()])
    await clickAB(w)
    await flushPromises()
    expect(player.seekTo).not.toHaveBeenCalled()
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("missing file: no playTrack, toast shown, label unchanged", async () => {
    window.api.getFileSize.mockRejectedValue(new Error("ENOENT"))
    const w = mountIt([done()])
    await clickAB(w)
    await flushPromises()
    expect(window.api.getFileSize).toHaveBeenCalledWith("/in/a.mp3")
    expect(player.playTrack).not.toHaveBeenCalled()
    expect(player.seekTo).not.toHaveBeenCalled()
    expect(window.api.showToast).toHaveBeenCalledWith("Original file can't be played", "error")
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("with an unrelated track current, A/B still flips back and forth", async () => {
    player.currentTrack = { file_path: "/other/song.mp3" }
    const w = mountIt([done()])
    await clickAB(w)
    await flushPromises()
    expect(player.playTrack).toHaveBeenLastCalledWith("/in/a.mp3")
    expect(abLabel(w)).toContain("Original")
    await clickAB(w)
    await flushPromises()
    expect(player.playTrack).toHaveBeenLastCalledWith("/out/a_reconstructed.flac")
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("Play resets the job's side", async () => {
    const w = mountIt([done()])
    await clickAB(w)
    await flushPromises()
    expect(abLabel(w)).toContain("Original")
    await w.find('[data-action="play"]').trigger("click")
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("label resets when the player moves to an unrelated file", async () => {
    const w = mountIt([done()])
    await clickAB(w)
    await flushPromises()
    expect(abLabel(w)).toContain("Original")
    player.currentTrack = { file_path: "/other/song.mp3" }
    await w.setProps({ jobs: [done()] })
    expect(abLabel(w)).toContain("Enhanced")
  })

  it("add to playlist opens the picker with newTrack", async () => {
    const w = mountIt([done()])
    await w.find('[data-action="playlist"]').trigger("click")
    expect(usePlaylistPickerStore().track).toEqual(expect.objectContaining({ id: 9 }))
  })

  it("reveal calls the preload method with outputPath", async () => {
    const w = mountIt([done()])
    await w.find('[data-action="reveal"]').trigger("click")
    expect(window.api.revealInFolder).toHaveBeenCalledWith("/out/a_reconstructed.flac")
  })

  it("tags results as reconstructed, not as a restored master", () => {
    const w = mountIt([done()])
    expect(w.find(".recon").text()).toBe("Reconstructed")
    expect(w.find(".facts").text()).toContain("MP3")
  })

  it("is open by default so the payoff of a run is visible", () => {
    expect(mountIt([done()]).find('[data-result]').exists()).toBe(true)
  })

  it("exposes the two sides as pressed buttons", () => {
    const w = mountIt([done()])
    expect(w.find('[data-side="enhanced"]').attributes("aria-pressed")).toBe("true")
    expect(w.find('[data-side="original"]').attributes("aria-pressed")).toBe("false")
  })
})
