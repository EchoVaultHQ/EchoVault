import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { useShortcutsStore, DEFAULT_SHORTCUTS } from "../../store/shortcuts.js"
import SettingsShortcuts from "./SettingsShortcuts.vue"

const keyButtons = (w) => w.findAll(".shortcut-key")
const key = (w, name) => keyButtons(w).find((b) => b.attributes("aria-label").startsWith(name))

describe("SettingsShortcuts.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("renders every shortcut as a real button that names its action and keys", () => {
    const wrapper = mountWithPlugins(SettingsShortcuts)
    expect(keyButtons(wrapper)).toHaveLength(16)
    expect(keyButtons(wrapper).every((b) => b.element.tagName === "BUTTON")).toBe(true)
    expect(key(wrapper, "Play / Pause").attributes("aria-label")).toBe("Play / Pause: Space. Press Enter to change.")
  })

  it("rebinds a shortcut: click, then press the keys", async () => {
    const wrapper = mountWithPlugins(SettingsShortcuts, { attachTo: document.body })
    const btn = key(wrapper, "Mute")
    await btn.trigger("click")
    expect(btn.text()).toBe("Press keys…")
    await btn.trigger("keydown", { key: "k" })
    expect(useShortcutsStore().keymap.muteToggle).toBe("K")
    wrapper.unmount()
  })

  it("Escape cancels and Backspace clears to Not set", async () => {
    const wrapper = mountWithPlugins(SettingsShortcuts, { attachTo: document.body })
    const btn = key(wrapper, "Mute")
    await btn.trigger("click")
    await btn.trigger("keydown", { key: "Escape" })
    expect(useShortcutsStore().keymap.muteToggle).toBe(DEFAULT_SHORTCUTS.muteToggle)
    await btn.trigger("click")
    await btn.trigger("keydown", { key: "Backspace" })
    expect(useShortcutsStore().keymap.muteToggle).toBeNull()
    expect(key(wrapper, "Mute").text()).toBe("Not set")
    wrapper.unmount()
  })

  it("announces a conflict, naming the other action, and lets you cancel or take the key", async () => {
    const wrapper = mountWithPlugins(SettingsShortcuts, { attachTo: document.body })
    const btn = key(wrapper, "Mute")
    await btn.trigger("click")
    await btn.trigger("keydown", { key: "s" }) // S is Toggle shuffle
    const alert = wrapper.find('[role="alert"]')
    expect(alert.text()).toContain("already used by “Toggle shuffle”")
    expect(useShortcutsStore().keymap.muteToggle).toBe("M")

    await alert.findAll("button").find((b) => b.text() === "Cancel").trigger("click")
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    await btn.trigger("click")
    await btn.trigger("keydown", { key: "s" })
    await wrapper.find('[role="alert"] button').trigger("click")
    expect(useShortcutsStore().keymap.muteToggle).toBe("S")
    expect(useShortcutsStore().keymap.shuffleToggle).toBeNull()
    wrapper.unmount()
  })

  it("asks before resetting everything", async () => {
    useShortcutsStore().setShortcut("muteToggle", "K")
    const wrapper = mountWithPlugins(SettingsShortcuts)
    await wrapper.findAll("button").find((b) => b.text().includes("Reset to defaults")).trigger("click")
    expect(useShortcutsStore().keymap.muteToggle).toBe("K")
    expect(wrapper.text()).toContain("Reset every shortcut?")
    await wrapper.findAll("button").find((b) => b.text() === "Cancel").trigger("click")
    expect(useShortcutsStore().keymap.muteToggle).toBe("K")
    await wrapper.findAll("button").find((b) => b.text().includes("Reset to defaults")).trigger("click")
    await wrapper.findAll("button").find((b) => b.text() === "Reset").trigger("click")
    expect(useShortcutsStore().keymap.muteToggle).toBe("M")
  })
})
