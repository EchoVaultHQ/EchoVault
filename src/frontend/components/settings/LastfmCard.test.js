import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { useLastfmStore } from "../../store/lastfm.js"
import LastfmCard from "./LastfmCard.vue"

const status = (over = {}) => ({ hasCredentials: false, connected: false, username: null, scrobblingEnabled: false, ...over })

async function mountWith(s) {
  window.api.lastfmGetStatus.mockResolvedValue(status(s))
  const wrapper = mountWithPlugins(LastfmCard)
  await flushPromises()
  return wrapper
}

describe("LastfmCard.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("starts at the keys step and won't save empty keys", async () => {
    const wrapper = await mountWith()
    expect(wrapper.find('[aria-current="step"]').text()).toContain("API keys")
    const save = wrapper.findAll("button").find((b) => b.text() === "Save keys")
    expect(save.attributes("disabled")).toBeDefined()
    await wrapper.findAll("input")[0].setValue("key")
    expect(save.attributes("disabled")).toBeDefined()
    await wrapper.findAll("input")[1].setValue("secret")
    expect(save.attributes("disabled")).toBeUndefined()
  })

  it("labels both inputs, not just by placeholder", async () => {
    const wrapper = await mountWith()
    expect(wrapper.findAll("input").map((i) => i.attributes("aria-label"))).toEqual(["API key", "API secret"])
  })

  it("saves trimmed keys once, showing a pending state", async () => {
    const wrapper = await mountWith()
    let release
    window.api.lastfmSaveCredentials.mockReturnValue(new Promise((r) => (release = r)))
    await wrapper.findAll("input")[0].setValue("  key  ")
    await wrapper.findAll("input")[1].setValue("secret")
    await wrapper.find("form").trigger("submit")
    await wrapper.find("form").trigger("submit") // a second press while pending does nothing
    expect(window.api.lastfmSaveCredentials).toHaveBeenCalledTimes(1)
    expect(window.api.lastfmSaveCredentials).toHaveBeenCalledWith("key", "secret")
    expect(wrapper.text()).toContain("Saving…")
    release({ ok: true })
    await flushPromises()
  })

  it("moves through connect and authorize", async () => {
    const wrapper = await mountWith({ hasCredentials: true })
    expect(wrapper.find('[aria-current="step"]').text()).toContain("Connect")
    window.api.lastfmConnect.mockResolvedValue({ ok: true })
    await wrapper.findAll("button").find((b) => b.text() === "Connect").trigger("click")
    await flushPromises()
    expect(wrapper.find('[aria-current="step"]').text()).toContain("Authorize")
    expect(wrapper.text()).toContain("Authorize EchoVault in the browser tab")
  })

  it("shows a failure as an alert", async () => {
    const wrapper = await mountWith({ hasCredentials: true })
    window.api.lastfmConnect.mockResolvedValue({ ok: false, error: "bad key" })
    await wrapper.findAll("button").find((b) => b.text() === "Connect").trigger("click")
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't connect: bad key")
  })

  it("labels the scrobble switch and asks before disconnecting", async () => {
    const wrapper = await mountWith({ hasCredentials: true, connected: true, username: "royal", scrobblingEnabled: true })
    expect(wrapper.text()).toContain("Connected as royal")
    expect(wrapper.find('[aria-labelledby="scrobble-label"]').exists()).toBe(true)
    await wrapper.findAll("button").find((b) => b.text() === "Disconnect").trigger("click")
    expect(window.api.lastfmDisconnect).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain("Disconnect from Last.fm?")
    window.api.lastfmDisconnect.mockResolvedValue()
    await wrapper.find('[role="alert"] button').trigger("click")
    expect(window.api.lastfmDisconnect).toHaveBeenCalled()
    expect(useLastfmStore().connected).toBeDefined()
  })
})
