import { describe, it, expect, beforeEach, vi } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import { createI18n } from "vue-i18n"
import { setActivePinia, createPinia } from "pinia"
import en from "../../locales/en.json"
import ja from "../../locales/ja.json"
import { chooseOption } from "../test-helpers.js"
import MediaManagement from "./MediaManagement.vue"
import { useLibraryScanStore } from "../store/libraryScan.js"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en, ja } })
const folder = (o = {}) => ({
  id: 1,
  path: "/music/FLAC",
  trackCount: 78,
  totalSize: 2 * 1024 * 1024 * 1024,
  losslessCount: 70,
  lossyCount: 6,
  alacCount: 2,
  loudnessScanned: 78,
  last_scanned_at: "2026-12-01 10:00:00",
  health: "ok",
  ...o,
})

async function mountPage(list = [folder()]) {
  window.api.getFolders.mockResolvedValue(list)
  const w = mount(MediaManagement, { global: { plugins: [i18n] }, attachTo: document.body })
  await flushPromises()
  return w
}
const rows = (w) => w.findAll("[data-folder-row]")

describe("MediaManagement", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    window.api.getFolderRemovalImpact.mockResolvedValue({ tracks: 78, plays: 12, inPlaylists: 5 })
  })

  it("shows folders in a table with format mix, loudness progress and totals in the header", async () => {
    const w = await mountPage()
    const row = rows(w)[0]
    expect(row.text()).toContain("FLAC")
    expect(row.text()).toContain("70 lossless")
    expect(row.text()).toContain("6 lossy")
    expect(row.text()).toContain("2 ALAC (not playable yet)")
    expect(row.text()).toContain("78/78")
    expect(w.text()).toContain("1 folder · 78 tracks · 2.0 GB")
  })

  it("has no decorative shader and no pagination", async () => {
    const w = await mountPage(Array.from({ length: 30 }, (_, i) => folder({ id: i, path: `/music/f${i}` })))
    expect(w.find(".glow-hero").exists()).toBe(false)
    expect(rows(w)).toHaveLength(30)
    expect(w.find(".pagination").exists()).toBe(false)
  })

  it("gives the empty state its own Add Folder button", async () => {
    const w = await mountPage([])
    expect(w.text()).toContain("No folders yet")
    window.api.addFolder.mockResolvedValue([folder()])
    await w.find('[data-action="add-folder-empty"]').trigger("click")
    await flushPromises()
    expect(window.api.addFolder).toHaveBeenCalled()
  })

  it("flags a folder that is missing and disables rescan for it", async () => {
    const w = await mountPage([folder({ health: "missing" })])
    expect(w.find('[data-testid="health"]').text()).toContain("not found")
    expect(w.find('[data-action="rescan"]').attributes("disabled")).toBeDefined()
  })

  it("filters and sorts, and remembers the sort", async () => {
    const w = await mountPage([
      folder({ id: 1, path: "/m/Alpha", trackCount: 5, totalSize: 10 }),
      folder({ id: 2, path: "/m/Beta", trackCount: 50, totalSize: 99 }),
    ])
    expect(rows(w).map((r) => r.find(".folder-name").text())).toEqual(["Alpha", "Beta"])
    await chooseOption(w.find('[data-field="sort"]'), "Tracks")
    expect(rows(w).map((r) => r.find(".folder-name").text())).toEqual(["Beta", "Alpha"])
    expect(localStorage.getItem("mediaFolderSort")).toBe("tracks")
    await w.find('[data-field="filter"]').setValue("alp")
    expect(rows(w)).toHaveLength(1)
    await w.find('[data-field="filter"]').setValue("zzz")
    expect(w.text()).toContain('No folders match "zzz"')
  })

  describe("removing", () => {
    it("never removes on one click: a dialog states the impact and that files are safe", async () => {
      const w = await mountPage()
      await w.find('[data-action="remove"]').trigger("click")
      await flushPromises()
      expect(window.api.removeFolder).not.toHaveBeenCalled()
      const dialog = w.find('[role="dialog"]')
      expect(dialog.attributes("aria-modal")).toBe("true")
      expect(dialog.text()).toContain("78 tracks will leave the library")
      expect(dialog.text()).toContain("5 of them are in playlists")
      expect(dialog.text()).toContain("play counts will be lost")
      expect(dialog.text()).toContain("not deleted")
    })

    it("Cancel and Escape close it without removing", async () => {
      const w = await mountPage()
      await w.find('[data-action="remove"]').trigger("click")
      await flushPromises()
      await w.find('[data-action="confirm-cancel"]').trigger("click")
      expect(w.find('[role="dialog"]').exists()).toBe(false)
      await w.find('[data-action="remove"]').trigger("click")
      await flushPromises()
      await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" })
      expect(w.find('[role="dialog"]').exists()).toBe(false)
      expect(window.api.removeFolder).not.toHaveBeenCalled()
    })

    it("confirming removes the folder and says so", async () => {
      const w = await mountPage()
      window.api.removeFolder.mockResolvedValue([])
      await w.find('[data-action="remove"]').trigger("click")
      await flushPromises()
      await w.find('[data-action="confirm-remove"]').trigger("click")
      await flushPromises()
      expect(window.api.removeFolder).toHaveBeenCalledWith("/music/FLAC")
      expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("Removed 1 folder"), "success")
      expect(w.find('[role="dialog"]').exists()).toBe(false)
    })

    it("a failed removal toasts an error instead of failing silently", async () => {
      const w = await mountPage()
      window.api.removeFolder.mockRejectedValue(new Error("db locked"))
      await w.find('[data-action="remove"]').trigger("click")
      await flushPromises()
      await w.find('[data-action="confirm-remove"]').trigger("click")
      await flushPromises()
      expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("Couldn't remove"), "error")
    })

    it("bulk-removes the selected folders with one summed confirmation", async () => {
      const w = await mountPage([folder({ id: 1, path: "/m/A" }), folder({ id: 2, path: "/m/B" })])
      window.api.removeFolder.mockResolvedValue([])
      await w.find('[data-field="select-all"]').setValue(true)
      expect(w.text()).toContain("2 selected")
      await w.find('[data-action="remove-selected"]').trigger("click")
      await flushPromises()
      expect(w.find('[role="dialog"]').text()).toContain("Remove 2 folders")
      expect(w.find('[role="dialog"]').text()).toContain("156 tracks")
      await w.find('[data-action="confirm-remove"]').trigger("click")
      await flushPromises()
      expect(window.api.removeFolder).toHaveBeenCalledTimes(2)
    })
  })

  describe("scanning", () => {
    it("rescans one folder from its row", async () => {
      const w = await mountPage()
      window.api.rescanFolder.mockResolvedValue([folder()])
      await w.find('[data-action="rescan"]').trigger("click")
      await flushPromises()
      expect(window.api.rescanFolder).toHaveBeenCalledWith("/music/FLAC")
    })

    it("catches a failed scan and tells the user", async () => {
      const w = await mountPage()
      window.api.rescanLibrary.mockRejectedValue(new Error("boom"))
      await w.find('[data-action="rescan-all"]').trigger("click")
      await flushPromises()
      expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("scan failed"), "error")
    })

    it("shows an accessible progress bar with a Cancel button that cancels", async () => {
      const w = await mountPage()
      const store = useLibraryScanStore()
      store.start("rescan")
      store.progress = { phase: "rescan", current: 3, total: 10, pct: 30, message: "a.flac", folderPath: "/music/FLAC" }
      await flushPromises()
      const bar = w.find('[role="progressbar"]')
      expect(bar.attributes("aria-valuenow")).toBe("30")
      expect(bar.attributes("aria-label")).toBeTruthy()
      expect(w.find('[role="status"]').text()).toContain("Scanning 3/10")
      await w.find('[data-action="cancel-scan"]').trigger("click")
      expect(window.api.cancelLibraryScan).toHaveBeenCalled()
    })

    it("keeps a result panel with what happened, including skipped folders, until dismissed", async () => {
      const w = await mountPage()
      const store = useLibraryScanStore()
      store.result = { phase: "rescan", checked: 120, total: 120, added: 4, canceled: false, unreachable: [{ path: "/gone", health: "missing" }] }
      store.warnings = [{ path: "/music/FLAC/sub", kind: "inside", other: "/music/FLAC" }]
      await flushPromises()
      const panel = w.find('[data-testid="scan-result"]')
      expect(panel.text()).toContain("120 files checked, 4 new tracks added")
      expect(panel.text()).toContain("Skipped /gone")
      expect(panel.text()).toContain("is inside /music/FLAC")
      await w.find('[data-action="dismiss-result"]').trigger("click")
      expect(w.find('[data-testid="scan-result"]').exists()).toBe(false)
    })
  })

  it("every icon button has an accessible name", async () => {
    const w = await mountPage()
    for (const b of w.findAll("button")) {
      expect((b.attributes("aria-label") || b.text()).trim(), b.html()).not.toBe("")
    }
  })

  it("has matching en and ja media keys", () => {
    const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [`${p}${k}`]))
    expect(flat(ja.media).sort()).toEqual(flat(en.media).sort())
  })
})
