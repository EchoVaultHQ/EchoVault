import { ref, computed, watch, onMounted, onUnmounted } from "vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import { useAppleStore } from "../store/apple.js"

export function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return "0:00"
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const ss = s.toString().padStart(2, "0")
  return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${ss}` : `${Math.floor(seconds / 60)}:${ss}`
}

/** "-1:23" for the time left, or "" when the length isn't known yet. */
export function formatRemaining(duration, currentTime) {
  if (!(duration > 0) || !Number.isFinite(duration)) return ""
  return `-${formatTime(Math.max(0, duration - (currentTime || 0)))}`
}

export function formatTotalDuration(seconds) {
  const totalMinutes = Math.round(seconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} min`
  return `${hours} h ${minutes} min`
}

// Volume Control
export function useVolumeControl(player) {
  // Derived from the shared store, not a per-component default, so normal
  // and immersive mode (separate calls to this composable) stay in sync.
  const volume = ref(player.volume * 100)

  watch(
    () => player.volume,
    (v) => {
      volume.value = v * 100
    }
  )

  const onVolumeChange = () => {
    player.setVolume(volume.value / 100)
  }

  const toggleMute = () => {
    player.toggleMute()
  }

  return {
    volume,
    onVolumeChange,
    toggleMute,
  }
}

export function getVolumeIcon(volumeValue, icons) {
  return volumeValue === 0 ? icons.VolumeMute : icons.Volume
}

// Progress Bar
const SEEK_STEP = 5
const SEEK_PAGE = 30

export function useProgressBar(player) {
  const hoverTimeVisible = ref(false)
  const hoverTime = ref(0)
  const hoverX = ref(0)
  const isDragging = ref(false)
  // 0..1 while dragging: the bar follows the pointer, the audio is seeked once on release
  const dragRatio = ref(0)
  let dragRect = null
  let dragEl = null
  let dragPointer = null

  const ratioAt = (clientX, rect) => Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))

  const showHoverTime = (event) => {
    if (isDragging.value || !(player.duration > 0)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = ratioAt(event.clientX, rect)
    hoverTime.value = player.duration * ratio
    hoverX.value = event.clientX - rect.left
    hoverTimeVisible.value = true
  }

  const hideHoverTime = () => {
    if (isDragging.value) return
    hoverTimeVisible.value = false
  }

  const seek = (event) => {
    if (!(player.duration > 0)) return
    const rect = event.currentTarget.getBoundingClientRect()
    player.seekTo(player.duration * ratioAt(event.clientX, rect))
  }

  const onDragMove = (event) => {
    if (!dragRect || event.pointerId !== dragPointer) return
    const ratio = ratioAt(event.clientX, dragRect)
    dragRatio.value = ratio
    hoverX.value = ratio * dragRect.width
    hoverTime.value = player.duration * ratio
  }

  const finishDrag = (commit, event) => {
    if (!isDragging.value) return
    const ratio = dragRatio.value
    isDragging.value = false
    hoverTimeVisible.value = false
    try {
      dragEl?.releasePointerCapture?.(dragPointer)
    } catch {
      // capture already gone (pointer left the window): nothing to release
    }
    dragRect = null
    dragEl = null
    dragPointer = null
    if (commit && player.duration > 0) player.seekTo(player.duration * ratio)
    void event
  }

  const onDragEnd = (event) => finishDrag(true, event)
  const onDragCancel = (event) => finishDrag(false, event)

  // pointerdown covers click-to-seek (no movement: the seek lands on release)
  // and drags. Capture keeps the stream even when the pointer leaves the bar
  // or the window, so a drag can't get stuck.
  const startDrag = (event) => {
    if (!(player.duration > 0)) return
    if (event.button != null && event.button !== 0) return
    dragEl = event.currentTarget
    dragRect = dragEl.getBoundingClientRect()
    dragPointer = event.pointerId
    try {
      dragEl.setPointerCapture?.(dragPointer)
    } catch {
      // synthetic or already-released pointer: dragging still works without capture
    }
    isDragging.value = true
    hoverTimeVisible.value = true
    dragRatio.value = ratioAt(event.clientX, dragRect)
    hoverX.value = dragRatio.value * dragRect.width
    hoverTime.value = player.duration * dragRatio.value
  }

  // Slider keys: arrows +/-5s, PageUp/PageDown +/-30s, Home/End.
  const onSeekKey = (event) => {
    if (!(player.duration > 0)) return
    const now = player.currentTime || 0
    const target = {
      ArrowRight: now + SEEK_STEP,
      ArrowUp: now + SEEK_STEP,
      ArrowLeft: now - SEEK_STEP,
      ArrowDown: now - SEEK_STEP,
      PageUp: now + SEEK_PAGE,
      PageDown: now - SEEK_PAGE,
      Home: 0,
      End: player.duration,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    player.seekTo(Math.max(0, Math.min(player.duration, target)))
  }

  return {
    hoverTimeVisible,
    hoverTime,
    hoverX,
    isDragging,
    dragRatio,
    showHoverTime,
    hideHoverTime,
    seek,
    startDrag,
    onDragMove,
    onDragEnd,
    onDragCancel,
    onSeekKey,
  }
}

// Playback Controls
export function usePlaybackControls(player) {
  const togglePlay = async () => {
    await player.togglePlay()
  }

  const playPreviousTrack = async () => {
    if (!player.hasPrevious) return
    await player.playPrevious()
  }

  const playNextTrack = async () => {
    if (!player.hasNext) return
    await player.playNext()
  }

  return {
    togglePlay,
    playPreviousTrack,
    playNextTrack,
  }
}

// Queue Management
export function useQueueManagement(player) {
  const displayedQueue = computed(() => {
    // shuffled / normal
    const baseList =
      player.shuffleEnabled && player.shuffleOrder?.length
        ? player.shuffleOrder.map((i) => player.queue[i])
        : player.queue

    if (!baseList.length) return baseList

    // get currently playing track in displayed list
    const currentIndex = baseList.findIndex(
      (t) => t.file_path === player.currentTrack?.file_path
    )

    if (currentIndex <= 0) return baseList

    // current track is always at top; played songs only come round again on repeat all
    const played = player.repeatMode === "all" ? baseList.slice(0, currentIndex) : []
    return [...baseList.slice(currentIndex), ...played]
  })

  const playSongFromQueue = async (track) => {
    // Identify by track, not the sidebar's rotated display index, since
    // that index doesn't map 1:1 onto player.queue/shuffleOrder.
    player.playFromQueue(track)
    await player.setTrack(track, false)
  }

  const removeFromQueue = (track) => {
    player.removeFromQueue(track)
  }

  return {
    displayedQueue,
    playSongFromQueue,
    removeFromQueue,
  }
}

// Lyrics sync — shared by ImmersiveMode and LyricsPanel so both stay
// identical without duplicating the rAF-driven active-line tracking.
export function useLyricsSync(player, windowRadius = 3) {
  const hasLyrics = computed(() => !!player.lyrics?.text)
  const plainLyricLines = computed(() =>
    (player.lyrics?.text || "").split("\n").filter((line) => line.trim())
  )

  // Active line is driven by the actual playback clock (player.getLiveTime(),
  // backed by the Web Audio context — there is no <audio> element in this app)
  // via requestAnimationFrame, not setInterval. The index is only written when
  // it actually changes, so Vue doesn't re-render on every frame.
  const activeIndex = ref(-1)
  let rafHandle = null

  function tickLyricSync() {
    const timestamps = player.lyrics?.timestamps
    if (timestamps?.length) {
      const t = player.getLiveTime()
      // Last line that has started: a gap between lines holds the one just sung.
      const idx = timestamps.findLastIndex((line) => t >= line.startTime)
      if (idx !== activeIndex.value) activeIndex.value = idx
    }
    rafHandle = requestAnimationFrame(tickLyricSync)
  }

  onMounted(() => {
    rafHandle = requestAnimationFrame(tickLyricSync)
  })

  onUnmounted(() => {
    if (rafHandle) cancelAnimationFrame(rafHandle)
  })

  watch(
    () => player.lyrics,
    () => {
      activeIndex.value = -1
    }
  )

  // Render only ±windowRadius lines around the active one (never the whole
  // list) so a long lyric file doesn't mean hundreds of DOM nodes.
  const visibleWindow = computed(() => {
    const timestamps = player.lyrics?.timestamps
    const active = activeIndex.value
    const slots = []
    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const realIdx = active + offset
      const line = timestamps?.[realIdx]
      slots.push({
        key: line ? `line-${realIdx}` : `pad-${offset}`,
        line,
        distance: Math.abs(offset),
      })
    }
    return slots
  })

  return { hasLyrics, plainLyricLines, visibleWindow }
}

// Like song
export function useTrackLike(player, t = null) {
  const say = (key, fallback, type, params) =>
    window.api.showToast?.(t ? t(key, params) : fallback, type)

  // Apple Music tracks aren't in the local database (no `id`), so a like goes
  // to the user's Apple Music Favorites. Removing goes through deleting the love rating.
  const toggleAppleLike = async (track) => {
    const apple = useAppleStore()
    if (!apple.catalogIdOf(track)) {
      say("apple.cantFavorite", "This song isn't in the Apple Music catalog, so it can't be favorited.", "info")
      return
    }
    const removing = Boolean(track.isLiked || apple.isLoved(track))
    try {
      const ok = removing ? await apple.unloveSong(track) : await apple.loveSong(track)
      if (!ok) throw new Error("favorite rejected")
      track.isLiked = !removing
      if (player.currentTrack?.file_path === track.file_path) player.currentTrack.isLiked = !removing
      if (removing) say("apple.unlovedToast", `Removed from Apple Music Favorites: ${track.title}`, "success", { title: track.title })
      else say("apple.lovedToast", `Added to Apple Music Favorites: ${track.title}`, "success", { title: track.title })
    } catch (err) {
      window.api.warn?.(`apple :: like toggle failed: ${err?.message || err}`)
      if (removing) say("apple.errors.unlove", "Couldn't remove that song from Favorites.", "error")
      else say("apple.errors.love", "Couldn't add that song to Favorites.", "error")
    }
  }

  // A YouTube song is liked on the listener's account, not in the database.
  const toggleYouTubeLike = async (track) => {
    const library = useYouTubeLibrary()
    const liked = !library.isLiked(track)
    const show = (value) => {
      track.isLiked = value
      if (player.currentTrack?.file_path === track.file_path) player.currentTrack.isLiked = value
    }
    show(liked)
    try {
      await library.setLiked(track, liked)
    } catch (err) {
      window.api.warn?.(`youtube :: like failed: ${err?.message || err}`)
      show(!liked)
      say("youtube.likeFailed", "YouTube didn't save that like.", "error")
      return
    }
    say(liked ? "youtube.likedToast" : "youtube.unlikedToast", liked ? "Liked on YouTube" : "Removed from your YouTube likes", "success")
  }

  // Defaults to the currently-playing track, but accepts any track object
  // (e.g. a row in a track list) so liking doesn't require playback first.
  const toggleLikedSong = async (targetTrack) => {
    const track = targetTrack ?? player.currentTrack
    if (track?.source === "apple") return toggleAppleLike(track)
    if (track?.source === "youtube") return toggleYouTubeLike(track)
    if (!track?.id) return

    const newStatus = !track.isLiked

    // change the like status for UI
    track.isLiked = newStatus

    // keep the now-playing heart in sync if it's a separate object for the same track
    if (
      player.currentTrack &&
      player.currentTrack !== track &&
      player.currentTrack.id === track.id
    ) {
      player.currentTrack.isLiked = newStatus
    }

    // send same to db; a server song's like has to reach its server first
    try {
      await window.api.toggleLike(track.id, newStatus)
    } catch (err) {
      window.api.error?.(`playerUtils :: like failed: ${err?.message ?? err}`)
      track.isLiked = !newStatus
      if (player.currentTrack?.id === track.id) player.currentTrack.isLiked = !newStatus
      window.api.showToast?.("Couldn't reach the music server, so the like was not saved.", "error")
      return
    }

    // notify listeners so other open views resync isLiked
    player.notifyLikedChange()

    // based on status, show toast

    if (newStatus) {
      window.api.showToast?.(
        `Track ${track.title} has been added to your liked songs.`,
        "success"
      )
    } else {
      window.api.showToast?.(
        `Track ${track.title} has been removed from your liked songs.`,
        "success"
      )
    }
  }

  return { toggleLikedSong }
}

// Generate stars
export function getStarStyle(index) {
  const left = Math.random() * 100
  const animationDuration = 2 + Math.random() * 4 // 2-6 seconds
  const animationDelay = Math.random() * 5 // 0-5 seconds delay
  const size = 1 + Math.random() * 2 // 1-3px star size

  return {
    left: `${left}%`,
    animationDuration: `${animationDuration}s`,
    animationDelay: `${animationDelay}s`,
    width: `${size}px`,
    height: `${size}px`,
  }
}
