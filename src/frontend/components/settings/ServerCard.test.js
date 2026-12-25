import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import ServerCard from "./ServerCard.vue"

const info = { id: 1, type: "navidrome", name: "Navidrome", username: "me", url: "http://h", songCount: 388, lastSyncedAt: "2026-12-25 10:00:00", status: "ok", progress: 0, error: null }
let api
let list

beforeEach(() => {
  setActivePinia(createPinia())
  list = []
  api = window.api.servers = {
    list: vi.fn(async () => list),
    onStatus: vi.fn(),
    connect: vi.fn(async () => ({ ok: true, server: info })),
    disconnect: vi.fn(async () => {}),
    impact: vi.fn(async () => ({ songs: 388, liked: 2, inPlaylists: 5 })),
    sync: vi.fn(),
  }
})

async function mount() {
  const wrapper = mountWithPlugins(ServerCard, { props: { type: "navidrome" } })
  await flushPromises()
  return wrapper
}
async function fill(wrapper, url = "h:4533") {
  const [address, user, password] = wrapper.findAll("input")
  await address.setValue(url)
  await user.setValue("me")
  await password.setValue("pw")
}
const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text().includes(text))

describe("ServerCard", () => {
  it("connects with what was typed", async () => {
    const wrapper = await mount()
    await fill(wrapper)
    await wrapper.find("form").trigger("submit")
    await flushPromises()
    expect(api.connect).toHaveBeenCalledWith({ type: "navidrome", url: "h:4533", username: "me", password: "pw" })
  })

  it("lets a Jellyfin user with no password connect", async () => {
    const wrapper = mountWithPlugins(ServerCard, { props: { type: "jellyfin" } })
    await flushPromises()
    const [address, user] = wrapper.findAll("input")
    await address.setValue("h:8096")
    await user.setValue("me")
    expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeUndefined()
    await wrapper.find("form").trigger("submit")
    expect(api.connect).toHaveBeenCalledWith({ type: "jellyfin", url: "h:8096", username: "me", password: "" })
  })

  it("warns that a plain HTTP address sends the password unencrypted", async () => {
    const wrapper = await mount()
    await fill(wrapper, "http://h")
    expect(wrapper.text()).toContain("unencrypted")
    await fill(wrapper, "https://h")
    expect(wrapper.text()).not.toContain("unencrypted")
  })

  it.each([
    ["auth", "Wrong username or password"],
    ["unreachable", "did not answer"],
    ["wrong-type", "not a Navidrome server"],
  ])("explains %s and keeps the fields", async (error, message) => {
    api.connect.mockResolvedValue({ ok: false, error })
    const wrapper = await mount()
    await fill(wrapper)
    await wrapper.find("form").trigger("submit")
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain(message)
    expect(wrapper.find("input").element.value).toBe("h:4533")
  })

  it("shows the connection, and disconnects only after confirming what goes", async () => {
    list = [info]
    const wrapper = await mount()
    expect(wrapper.find("form").exists()).toBe(false)
    expect(wrapper.text()).toContain("me")
    expect(wrapper.text()).toContain("388")
    await button(wrapper, "Sync now").trigger("click")
    expect(api.sync).toHaveBeenCalledWith(1)
    await button(wrapper, "Disconnect").trigger("click")
    await flushPromises()
    expect(api.disconnect).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain("388 songs")
    expect(wrapper.text()).toContain("5 of them in playlists")
    await button(wrapper, "Yes, disconnect").trigger("click")
    expect(api.disconnect).toHaveBeenCalledWith(1)
  })

  it("asks to sign in again when the server rejected the sign-in", async () => {
    list = [{ ...info, status: "signed-out" }]
    const wrapper = await mount()
    expect(wrapper.find("form").exists()).toBe(true)
    expect(wrapper.find("input").element.value).toBe("http://h")
    expect(wrapper.text()).toContain("Sign in again")
    await fill(wrapper, "http://new")
    await wrapper.find("form").trigger("submit")
    await flushPromises()
    expect(api.connect).toHaveBeenCalledWith({ type: "navidrome", url: "http://new", username: "me", password: "pw", id: 1 })
    await button(wrapper, "Disconnect").trigger("click")
    await flushPromises()
    await button(wrapper, "Yes, disconnect").trigger("click")
    expect(api.disconnect).toHaveBeenCalledWith(1)
  })

  it("labels each field and shows what an address looks like", async () => {
    const wrapper = await mount()
    expect(wrapper.findAll("label").map((l) => l.text())).toEqual(["Server address", "Username", "Password"])
    expect(wrapper.find("input").attributes("placeholder")).toBe("http://192.168.1.10:4533")
    expect(wrapper.text()).toContain("https://music.example.com")
  })

  it("can show the typed password and hide it again", async () => {
    const wrapper = await mount()
    const password = () => wrapper.findAll("input")[2].attributes("type")
    expect(password()).toBe("password")
    await wrapper.find('[aria-label="Show password"]').trigger("click")
    expect(password()).toBe("text")
    await wrapper.find('[aria-label="Hide password"]').trigger("click")
    expect(password()).toBe("password")
  })
})

describe("ServerCard editing a connection", () => {
  it("lets a connected server's address be changed", async () => {
    list = [info]
    const wrapper = await mount()
    await button(wrapper, "Edit").trigger("click")
    expect(wrapper.find("input").element.value).toBe("http://h")
    await fill(wrapper, "http://moved")
    await wrapper.find("form").trigger("submit")
    await flushPromises()
    expect(api.connect).toHaveBeenCalledWith({ type: "navidrome", url: "http://moved", username: "me", password: "pw", id: 1 })
    expect(wrapper.find("form").exists()).toBe(false)
  })

  it("can be cancelled", async () => {
    list = [info]
    const wrapper = await mount()
    await button(wrapper, "Edit").trigger("click")
    await button(wrapper, "Cancel").trigger("click")
    expect(wrapper.find("form").exists()).toBe(false)
  })
})
