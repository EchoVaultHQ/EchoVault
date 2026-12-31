// Plays the files the OS asked EchoVault to open.
import { attachCoverUrl } from "./trackFormat.js"

export function bindOpenedFiles(player) {
  const play = async () => {
    try {
      const tracks = await window.api.takeOpenedFiles?.()
      if (tracks?.length) await player.playQueue(tracks.map(attachCoverUrl), 0)
    } catch (err) {
      window.api.error?.(`opened files :: ${err?.message || err}`)
    }
  }
  const unsubscribe = window.api.onFilesOpened?.(play)
  play() // whatever launched the app
  return () => unsubscribe?.()
}
