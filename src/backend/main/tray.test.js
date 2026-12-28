import { describe, expect, it, vi } from "vitest"

const menus = []
let update
vi.mock("electron", () => ({
  app: {},
  ipcMain: { on: (_, fn) => (update = fn) },
  Menu: { buildFromTemplate: (items) => (menus.push(items), items) },
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
  Tray: class {
    setToolTip() {}
    setContextMenu() {}
  },
}))
vi.mock("electron-log/main", () => ({ default: { info: () => {} } }))

const { registerTrayHandlers } = await import("./tray.js")

describe("tray menu", () => {
  it("keeps long titles and artist credits from widening the menu", () => {
    globalThis.__dirname ??= "."
    registerTrayHandlers({})
    update({}, { title: "A very long song title ".repeat(4), artist: "Anirudh Ravichander, Super Subu, M.S Krsna" })

    const [title, artist] = menus.at(-1)
    expect(Array.from(title.label).length).toBeLessThanOrEqual(36)
    expect(title.label.endsWith("…")).toBe(true)
    expect(artist.label).toBe("Anirudh Ravichander, Super Subu, M.…")
  })

  it("shows one line when nothing is playing", () => {
    update({}, { title: "", artist: "" })
    expect(menus.at(-1)[0].label).toBe("Nothing playing")
    expect(menus.at(-1)[1]).toEqual({ type: "separator" })
  })
})
