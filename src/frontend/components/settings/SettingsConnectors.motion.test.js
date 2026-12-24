import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { isMotionArtEnabled } from "../../utils/motionArtPref.js"
import SettingsConnectors from "./SettingsConnectors.vue"

describe("SettingsConnectors animated album art", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.lastfmGetStatus.mockResolvedValue({ hasCredentials: false, connected: false })
  })

  it("is off until the user turns it on, and says what is sent", async () => {
    const wrapper = mountWithPlugins(SettingsConnectors)
    await flushPromises()
    const card = wrapper.find("#setting-motion-art")
    const sw = card.find('[role="switch"]')
    expect(sw.attributes("aria-checked")).toBe("false")
    expect(isMotionArtEnabled()).toBe(false)
    expect(card.text()).toContain("Sends the album and artist name to Apple")
    await sw.trigger("click")
    expect(isMotionArtEnabled()).toBe(true)
  })
})
