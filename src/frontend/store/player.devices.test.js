import { audioMocks } from "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlayerStore } from "./player.js"

const ctx = () => audioMocks.context

describe("usePlayerStore output devices", () => {
  let store
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    store = usePlayerStore()
  })

  it("only selects a device once the output accepted it", async () => {
    let release
    ctx().setSinkId.mockReturnValueOnce(new Promise((r) => (release = r)))
    const pending = store.setOutputDevice("usb-dac")
    expect(store.outputDeviceId).toBe("") // not switched yet
    release()
    expect(await pending).toBe(true)
    expect(store.outputDeviceId).toBe("usb-dac")
    expect(localStorage.getItem("outputDeviceId")).toBe("usb-dac")
    expect(store.outputDeviceError).toBe("")
  })

  it("keeps the previous device and records why when a switch fails", async () => {
    store.outputDeviceId = "speakers"
    ctx().setSinkId.mockRejectedValueOnce(new Error("device busy"))
    expect(await store.setOutputDevice("usb-dac")).toBe(false)
    expect(store.outputDeviceId).toBe("speakers")
    expect(store.outputDeviceError).toBe("device busy")
    await store.setOutputDevice("speakers")
    expect(store.outputDeviceError).toBe("") // cleared by the next attempt
  })

  it("applies the system default immediately, since it always exists", async () => {
    store.outputDeviceId = "usb-dac"
    const pending = store.setOutputDevice("")
    expect(store.outputDeviceId).toBe("")
    await pending
  })

  it("tracks the listing state and failures", async () => {
    expect(store.outputDevicesStatus).toBe("idle")
    const done = store.refreshOutputDevices()
    expect(store.outputDevicesStatus).toBe("loading")
    await done
    expect(store.outputDevicesStatus).toBe("ready")
    navigator.mediaDevices.enumerateDevices.mockRejectedValueOnce(new Error("nope"))
    await store.refreshOutputDevices()
    expect(store.outputDevicesStatus).toBe("error")
  })

  it("remembers when the device-name permission was refused, and clears it on success", async () => {
    navigator.mediaDevices.getUserMedia.mockRejectedValueOnce(new Error("denied"))
    await store.requestDeviceLabelsPermission()
    expect(store.deviceLabelsDenied).toBe(true)
    await store.requestDeviceLabelsPermission()
    expect(store.deviceLabelsDenied).toBe(false)
  })
})
