import { watch } from "vue"

// Media keys, headset buttons and the OS "now playing" panel.
// ponytail: Chromium only shows this while an <audio> element plays, so the
// native engine gets none of it; that needs MPRIS/SMTC support in the engine.
// No artwork yet: the OS cannot read echovault:// cover URLs.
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

  const stopTrack = watch(
    () => [player.currentTrack?.title, player.currentTrack?.artist, player.currentTrack?.album],
    ([title, artist, album]) => {
      session.metadata = title ? new MediaMetadata({ title, artist: artist || "", album: album || "" }) : null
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
