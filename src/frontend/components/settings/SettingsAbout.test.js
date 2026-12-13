import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import SettingsAbout from "./SettingsAbout.vue"

describe("SettingsAbout.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getAppVersion.mockResolvedValue("1.2.3")
  })

  const checkButton = (w) => w.findAll("button").find((b) => b.text().includes("Check for updates") || b.text().includes("Checking"))

  it("shows the version and no decorative shader", async () => {
    const wrapper = mountWithPlugins(SettingsAbout)
    await flushPromises()
    expect(wrapper.text()).toContain("Version 1.2.3")
    expect(wrapper.find("canvas").exists()).toBe(false)
  })

  it("says it is up to date after a successful check", async () => {
    window.api.checkForUpdates.mockResolvedValue({ available: false })
    const wrapper = mountWithPlugins(SettingsAbout)
    await checkButton(wrapper).trigger("click")
    await flushPromises()
    expect(wrapper.find('[role="status"]').text()).toContain("You're up to date")
  })

  it("does not claim 'up to date' when the check itself failed", async () => {
    window.api.checkForUpdates.mockResolvedValue({ available: false, failed: true })
    const wrapper = mountWithPlugins(SettingsAbout)
    await checkButton(wrapper).trigger("click")
    await flushPromises()
    const text = wrapper.find('[role="status"]').text()
    expect(text).toContain("Couldn't check for updates")
    expect(text).not.toContain("up to date")
  })

  it("treats a thrown check as a failure too", async () => {
    window.api.checkForUpdates.mockRejectedValue(new Error("offline"))
    const wrapper = mountWithPlugins(SettingsAbout)
    await checkButton(wrapper).trigger("click")
    await flushPromises()
    expect(wrapper.find('[role="status"]').text()).toContain("Couldn't check for updates")
  })

  it("translates the failure toast when the download link cannot be opened", async () => {
    window.api.checkForUpdates.mockResolvedValue({ available: true, version: "2.0.0", url: "https://github.com/x" })
    window.api.openExternal.mockResolvedValue({ success: false })
    window.api.showToast = vi.fn()
    const wrapper = mountWithPlugins(SettingsAbout)
    await checkButton(wrapper).trigger("click")
    await flushPromises()
    await wrapper.find('[role="status"] a').trigger("click")
    await flushPromises()
    expect(window.api.showToast).toHaveBeenCalledWith("Could not open the download link.", "error")
  })

  it("lists the engine and platform, and copies them", async () => {
    const write = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true })
    const wrapper = mountWithPlugins(SettingsAbout)
    await flushPromises()
    expect(wrapper.text()).toContain("Standard (Chromium audio)")
    expect(wrapper.text()).toContain("linux")
    await wrapper.findAll("button").find((b) => b.text().includes("Copy details")).trigger("click")
    await flushPromises()
    expect(write).toHaveBeenCalledWith(expect.stringContaining("EchoVault 1.2.3"))
    expect(wrapper.text()).toContain("Copied")
  })
})
