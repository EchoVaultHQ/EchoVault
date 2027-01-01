import { describe, it, expect, vi, beforeEach } from "vitest"
import { defineComponent, h } from "vue"
import { createPinia, setActivePinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { resetApiMocks } from "../test-setup.js"
import { useTransfer, report } from "./useTransfer.js"

let transfer, router, toasts
beforeEach(() => {
  resetApiMocks()
  setActivePinia(createPinia())
  report.value = null
  toasts = []
  document.addEventListener("show-toast", (e) => toasts.push(e.detail))
  router = createTestRouter()
  mountWithPlugins(defineComponent({ setup: () => ((transfer = useTransfer()), () => h("div")) }), { router })
})

describe("useTransfer", () => {
  it("says nothing when the dialog is cancelled", async () => {
    window.api.transfer.exportBackup = vi.fn(async () => ({ canceled: true }))
    await transfer.exportBackup()
    expect(toasts).toEqual([])
    expect(report.value).toBeNull()
  })

  it("reports songs an import could not find and opens the new playlist", async () => {
    window.api.transfer.importPlaylist = vi.fn(async () => ({
      playlistId: 7,
      name: "Road",
      added: 2,
      unmatched: [{ artist: "A", title: "One" }, { path: "/x/two.mp3" }],
    }))
    await transfer.importPlaylist()
    await flushPromises()
    expect(report.value.message).toContain("Road")
    expect(report.value.lines).toEqual(["A - One", "/x/two.mp3"])
    expect(router.currentRoute.value.path).toBe("/playlists/7")
  })

  it("names missing folders after a restore", async () => {
    window.api.transfer.restoreBackup = vi.fn(async () => ({
      likes: 1,
      failedLikes: 0,
      playlists: 2,
      added: 3,
      unmatched: [],
      missingFolders: ["/gone"],
    }))
    await transfer.restoreBackup()
    expect(report.value.folders).toEqual(["/gone"])
  })

  it("explains a file it cannot read", async () => {
    window.api.transfer.restoreBackup = vi.fn(async () => {
      throw new Error("Error invoking remote method: Error: backup-newer")
    })
    await transfer.restoreBackup()
    expect(toasts[0]).toMatchObject({ type: "error", message: "This backup is from a newer version of EchoVault. Update the app first." })
  })

  it("says how many songs an export had to leave out", async () => {
    window.api.transfer.exportPlaylist = vi.fn(async () => ({ written: 3, skipped: 1 }))
    await transfer.exportPlaylist("liked")
    expect(toasts[0].message).toBe("Songs exported: 3. Not on this computer: 1.")
  })
})
