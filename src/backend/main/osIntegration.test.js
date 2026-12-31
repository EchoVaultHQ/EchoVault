import { describe, expect, it, vi } from "vitest"

const on = {}
const handle = {}
const start = vi.fn(() => 7)
const stop = vi.fn()
vi.mock("electron", () => ({
  app: { name: "EchoVault", isPackaged: true, getPath: () => "/nowhere" },
  ipcMain: { on: (ch, fn) => (on[ch] = fn), handle: (ch, fn) => (handle[ch] = fn) },
  Menu: { buildFromTemplate: (items) => items, setApplicationMenu: vi.fn() },
  powerSaveBlocker: { start, stop },
}))
vi.mock("electron-log/main", () => ({ default: { warn: () => {} } }))

const { registerOsIntegration, buildAppMenu, closeQuits } = await import("./osIntegration.js")

describe("os integration", () => {
  const mainWindow = { show: vi.fn(), webContents: { send: vi.fn() } }
  registerOsIntegration(mainWindow)

  it("holds one wake lock while playing", () => {
    on["player:playing"]({}, true)
    on["player:playing"]({}, true)
    expect(start).toHaveBeenCalledTimes(1)
    on["player:playing"]({}, false)
    on["player:playing"]({}, false)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it("opens settings from the menu", () => {
    const send = vi.fn()
    const [first] = buildAppMenu(send, { isMac: true, isDev: false })
    first.submenu.find((i) => i.accelerator === "CmdOrCtrl+,").click()
    expect(send).toHaveBeenCalledWith("open-settings")
  })

  it("hides on close by default, even if saving fails", () => {
    expect(closeQuits()).toBe(false)
    expect(handle["app:set-close-quits"]({}, true)).toBe(false)
  })
})
