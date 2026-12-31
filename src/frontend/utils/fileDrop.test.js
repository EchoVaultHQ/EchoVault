import { describe, it, expect, vi } from "vitest"
import { bindFileDrop } from "./fileDrop.js"
import { TRACKS_MIME } from "./dragTracks.js"

function drop(types, files = []) {
  const event = new Event("drop", { cancelable: true })
  event.dataTransfer = { types, files }
  window.dispatchEvent(event)
  return event
}

describe("bindFileDrop", () => {
  it("plays known songs, hints at loose files and ignores dragged rows", async () => {
    window.api = {
      pathForFile: (f) => f.name,
      dropPaths: vi.fn(async () => ({ tracks: [{ file_path: "/m/a.flac" }], unknown: 1 })),
    }
    const player = { playQueue: vi.fn() }
    const notify = vi.fn()
    const unbind = bindFileDrop({ player, route: { path: "/" }, notify })

    drop(["Files", TRACKS_MIME])
    expect(window.api.dropPaths).not.toHaveBeenCalled()

    const event = drop(["Files"], [{ name: "/m/a.flac" }, { name: "/m/b.flac" }])
    expect(event.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("trackList.dropFolderInstead"))
    expect(player.playQueue).toHaveBeenCalled()
    unbind()
  })
})
