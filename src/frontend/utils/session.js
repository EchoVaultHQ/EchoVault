// The last queue, song and position, kept across restarts.
const KEY = "playbackSession"
// ponytail: a window around the current song keeps a huge library inside the
// localStorage quota; move to a file if the whole queue must survive.
const LIMIT = 1000

export function saveSession(player) {
  const track = player.currentTrack
  if (!track?.file_path) return
  let queue = player.queue
  let index = queue.findIndex((t) => t.file_path === track.file_path)
  if (index === -1) [queue, index] = [[track], 0]
  const start = Math.max(0, Math.min(index - LIMIT / 2, queue.length - LIMIT))
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ queue: queue.slice(start, start + LIMIT), index: index - start, time: player.currentTime })
    )
  } catch (err) {
    window.api?.warn?.(`session :: save failed: ${err?.message || err}`)
  }
}

// Comes back paused; the first press of play loads the song and jumps there.
export function restoreSession(player) {
  let saved
  try {
    saved = JSON.parse(localStorage.getItem(KEY))
  } catch {
    return
  }
  const track = saved?.queue?.[saved.index]
  if (!track?.file_path || player.currentTrack?.file_path) return

  const time = Number(saved.time) || 0
  const duration = Number(track.duration) || 0
  player.queue = saved.queue
  player.currentIndex = saved.index
  player.currentTrack = { ...track }
  player.currentTime = time
  player.duration = duration
  player.progress = duration ? Math.min(1, time / duration) : 0
  player.resumeAt = time
  player.syncShuffleOrder?.() // shuffle is remembered too
  player.getLyrics()
}
