// Folders and songs dropped onto the window from the file manager.
import { TRACKS_MIME } from "./dragTracks.js"
import { attachCoverUrl } from "./trackFormat.js"

export function bindFileDrop({ player, route, notify }) {
  const isFiles = (e) => e.dataTransfer?.types.includes("Files") && !e.dataTransfer.types.includes(TRACKS_MIME)

  const onDragOver = (e) => {
    if (isFiles(e)) e.preventDefault()
  }

  const onDrop = async (e) => {
    if (!isFiles(e)) return
    const handled = e.defaultPrevented
    e.preventDefault() // or the window would navigate to the file
    // Enhance Studio takes its own drops
    if (handled || route.path === "/enhance") return
    const paths = Array.from(e.dataTransfer.files, (f) => window.api.pathForFile(f)).filter(Boolean)
    if (!paths.length) return
    try {
      const { tracks, unknown } = await window.api.dropPaths(paths)
      if (tracks.length) await player.playQueue(tracks.map(attachCoverUrl), 0)
      if (unknown) notify("trackList.dropFolderInstead")
    } catch (err) {
      window.api.error?.(`file drop :: ${err?.message || err}`)
    }
  }

  window.addEventListener("dragover", onDragOver)
  window.addEventListener("drop", onDrop)
  return () => {
    window.removeEventListener("dragover", onDragOver)
    window.removeEventListener("drop", onDrop)
  }
}
