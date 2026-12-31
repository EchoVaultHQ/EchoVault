import { watch } from "vue"
import { coverSrc } from "./sourcePath.js"

// Media keys, headset buttons and the OS "now playing" panel.
// ponytail: Chromium only shows this while an <audio> element plays, so the
// native engine gets none of it; that needs MPRIS/SMTC support in the engine.
export function bindMediaSession(player, session = globalThis.navigator?.mediaSession) {
  if (!session) return () => {}

  const handlers = {
    play: () => !player.isPlaying && player.togglePlay(),
    pause: () => player.isPlaying && player.togglePlay(),
    nexttrack: () => player.playNext(),
    previoustrack: () => player.playPrevious(),
    seekto: ({ seekTime }) => player.seekTo(seekTime),
  }
  for (const [action, handler] of Object.entries(handlers)) session.setActionHandler(action, handler)

  // Web covers go to the OS as they are; files on disk as a data: URL.
  async function artworkFor(cover) {
    const url = coverSrc(cover)
    if (!url) return []
    if (/^https?:/.test(url)) return [{ src: url }]
    const data = await window.api.getCoverDataUrl?.(cover.replace(/^echovault:\/\//, ""))
    return data ? [{ src: data, type: "image/jpeg" }] : []
  }

  let latest = 0
  const stopTrack = watch(
    () => [player.currentTrack?.title, player.currentTrack?.artist, player.currentTrack?.album, player.currentTrack?.cover],
    async ([title, artist, album, cover]) => {
      const request = ++latest
      const info = { title, artist: artist || "", album: album || "" }
      session.metadata = title ? new MediaMetadata(info) : null
      if (!title) return
      const artwork = await artworkFor(cover).catch(() => [])
      if (request === latest && artwork.length) session.metadata = new MediaMetadata({ ...info, artwork })
    },
    { immediate: true }
  )
  const stopState = watch(
    () => player.isPlaying,
    (playing) => (session.playbackState = playing ? "playing" : "paused"),
    { immediate: true }
  )

  return () => {
    stopTrack()
    stopState()
    for (const action of Object.keys(handlers)) session.setActionHandler(action, null)
  }
}
