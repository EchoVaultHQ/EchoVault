import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { useProfileStore } from "../../store/profile.js"
import SettingsGeneral from "./SettingsGeneral.vue"

describe("SettingsGeneral.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.profile.setUsername.mockResolvedValue()
  })

  it("holds both the profile and the language cards", () => {
    const wrapper = mountWithPlugins(SettingsGeneral)
    expect(wrapper.find("input").attributes("aria-label")).toBe("Display name")
    expect(wrapper.find('[aria-label="Display language"]').exists()).toBe(true)
  })

  it("labels the name field, trims it and confirms the save", async () => {
    const wrapper = mountWithPlugins(SettingsGeneral)
    const input = wrapper.find("input")
    expect(input.attributes("aria-label")).toBe("Display name")
    expect(input.attributes("maxlength")).toBe("40")
    await input.setValue("  Royal  ")
    await input.trigger("blur")
    await flushPromises()
    expect(window.api.profile.setUsername).toHaveBeenCalledWith("Royal")
    expect(wrapper.find(".saved").text()).toBe("Saved")
  })

  it("does not save, or claim to have saved, when the name did not change", async () => {
    useProfileStore().username = "Royal"
    const wrapper = mountWithPlugins(SettingsGeneral)
    await wrapper.find("input").trigger("blur")
    await flushPromises()
    expect(window.api.profile.setUsername).not.toHaveBeenCalled()
    expect(wrapper.find(".saved").text()).toBe("")
  })

  it("switches the display language and remembers it", async () => {
    const wrapper = mountWithPlugins(SettingsGeneral)
    const radios = wrapper.findAll('[aria-label="Display language"] [role="radio"]')
    expect(radios[0].attributes("aria-checked")).toBe("true")
    await radios[1].trigger("click")
    expect(localStorage.getItem("locale")).toBe("ja")
    expect(wrapper.findAll('[role="radio"]')[1].attributes("aria-checked")).toBe("true")
    expect(wrapper.findAll('[role="radio"]')[0].attributes("aria-checked")).toBe("false")
  })
})
