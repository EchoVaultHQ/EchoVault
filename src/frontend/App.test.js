import "./store/player.audio-mocks.js"
import { usePlayerStore } from "./store/player.js"
import "./store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { createI18n } from "vue-i18n"
import { mount, flushPromises } from "@vue/test-utils"
import { createTestRouter } from "./test-helpers.js"
import en from "../locales/en.json"
import { useLayoutStore } from "./store/layout.js"
import App from "./App.vue"
import { isMiniPlayerActive } from "./utils/miniPlayerState.js"

const page = (name) => ({ name, template: `<div class="page-${name}">${name}</div>` })

const stubs = {
  TopBar: { template: '<div class="topbar-stub" />' },
  SideNav: { template: '<div class="sidenav-stub" />' },
  RightPanel: { template: '<div class="rightpanel-stub" />' },
  ImmersiveMode: { template: '<div class="immersive-stub" />' },
  MiniPlayer: true,
  Toast: true,
  UpdateBanner: true,
  OnboardingTour: true,
  PlayerBar: {
    emits: ["toggle-queue", "toggle-immersive-mode", "open-equalizer"],
    template:
      '<div class="playerbar-stub"><button class="q" @click="$emit(\'toggle-queue\')"/><button class="im" @click="$emit(\'toggle-immersive-mode\')"/></div>',
  },
}

async function mountApp() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createTestRouter([
    { path: "/", component: page("home") },
    { path: "/songs", component: page("songs") },
    { path: "/settings", component: page("settings") },
  ])
  router.push("/")
  await router.isReady()
  const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })
  const wrapper = mount(App, { global: { plugins: [router, pinia, i18n], stubs } })
  await flushPromises()
  return { wrapper, router }
}

describe("App.vue shell", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    window.api.profile = { get: vi.fn().mockResolvedValue({ username: "", avatar_path: null }) }
  })

  it("collapses the panel column when no panel is open and opens it to 380px", async () => {
    const { wrapper } = await mountApp()
    expect(wrapper.find(".main-layout").attributes("style")).toContain("--panel-w: 0px")
    useLayoutStore().setPanel("queue")
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".main-layout").attributes("style")).toContain("--panel-w: 380px")
  })

  it("the sidebar is a fixed slim rail column", async () => {
    const { wrapper } = await mountApp()
    expect(wrapper.find(".main-layout").attributes("style")).toContain("--sidebar-w: 64px")
  })

  it("the player bar's toggle-queue event toggles the queue panel", async () => {
    const { wrapper } = await mountApp()
    const layout = useLayoutStore()
    await wrapper.find(".q").trigger("click")
    expect(layout.panel).toBe("queue")
    await wrapper.find(".q").trigger("click")
    expect(layout.panel).toBeNull()
  })

  it("mounts the right panel once and no longer mounts queue/lyrics panels itself", async () => {
    const { wrapper } = await mountApp()
    expect(wrapper.findAll(".rightpanel-stub")).toHaveLength(1)
    expect(wrapper.find(".queue-panel").exists()).toBe(false)
    expect(wrapper.find(".lyrics-panel").exists()).toBe(false)
  })

  it("reloads a library screen when files change on disk, and no other screen", async () => {
    let changed
    window.api.onLibraryChanged = (cb) => ((changed = cb), () => {})
    const { wrapper, router } = await mountApp()
    const home = wrapper.find(".page-home").element
    changed()
    await flushPromises()
    expect(wrapper.find(".page-home").element).not.toBe(home)

    await router.push("/settings")
    await flushPromises()
    const settings = wrapper.find(".page-settings").element
    changed()
    await flushPromises()
    expect(wrapper.find(".page-settings").element).toBe(settings)
    delete window.api.onLibraryChanged
  })

  it("renders the routed page and swaps it on navigation without leaving the content area empty", async () => {
    const { wrapper, router } = await mountApp()
    expect(wrapper.find(".content-area .page-home").exists()).toBe(true)
    await router.push("/songs")
    await flushPromises()
    expect(wrapper.find(".content-area .page-songs").exists()).toBe(true)
    expect(wrapper.find(".content-area").text()).not.toBe("")
  })

  it("mounts exactly one ambient background inside the layout", async () => {
    const { wrapper } = await mountApp()
    expect(wrapper.findAll(".main-layout .ambient")).toHaveLength(1)
  })

  it("leaves a key alone once a focused control has used it", async () => {
    const { wrapper } = await mountApp()
    const event = new KeyboardEvent("keydown", { key: " ", code: "Space", cancelable: true })
    const player = usePlayerStore()
    const toggle = vi.spyOn(player, "togglePlay").mockImplementation(() => {})
    event.preventDefault()
    window.dispatchEvent(event)
    expect(toggle).not.toHaveBeenCalled()
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space" }))
    expect(toggle).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it("immersive mode marks the root and hides the shell", async () => {
    const { wrapper } = await mountApp()
    await wrapper.find(".im").trigger("click")
    expect(wrapper.find("#app").classes()).toContain("immersive-active")
    expect(window.api.setImmersiveMode).toHaveBeenCalled()
  })

  it("drops immersive mode while the mini player is up, so only one video plays", async () => {
    const { wrapper } = await mountApp()
    await wrapper.find(".im").trigger("click")
    isMiniPlayerActive.value = true
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".immersive-stub").exists()).toBe(false)
    isMiniPlayerActive.value = false
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".immersive-stub").exists()).toBe(true)
    wrapper.unmount()
  })
})
