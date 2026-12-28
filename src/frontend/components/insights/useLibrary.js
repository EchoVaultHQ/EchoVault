import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue"
import { usePlayerStore } from "../../store/player.js"

export function useLibrary() {
  const player = usePlayerStore()
  const tracks = shallowRef([])
  const status = ref({ countries: {}, artists: 0, checked: 0, tagsLeft: 0, lookupEnabled: false })
  const loaded = ref(false)
  const failed = ref(false)

  async function run(work) {
    try {
      await work()
      failed.value = false
    } catch (err) {
      // a side request failing must not replace a page that already has data
      failed.value = !loaded.value
      window.api.warn?.(`insights :: load failed: ${err?.message || err}`)
    }
  }
  const loadStatus = async () => (status.value = await window.api.analytics.libraryStatus())
  const load = () =>
    run(async () => {
      tracks.value = await window.api.analytics.library()
      await loadStatus()
      loaded.value = true
    })

  // the artist now playing: library, music server, Apple Music or YouTube Music
  const nowPlaying = ref(null)
  async function placePlaying() {
    const track = player.currentTrack
    const found = track?.file_path
      ? await window.api.analytics.artistCountry(track.artist || "", track.file_path)
      : null
    // the song may have changed while we waited
    if (player.currentTrack?.file_path === track?.file_path) nowPlaying.value = found
  }
  watch(() => player.currentTrack?.file_path, () => run(placePlaying), { immediate: true })

  let stop = null
  onMounted(() => {
    load()
    stop = window.api.analytics.onUpdated(() =>
      run(async () => {
        const reading = status.value.tagsLeft
        const revision = status.value.revision
        await loadStatus()
        await placePlaying()
        // genres and years arrived: fetch the tracks that now carry them
        if ((reading && !status.value.tagsLeft) || status.value.revision !== revision) await load()
      })
    )
  })
  onBeforeUnmount(() => stop?.())

  const playingCountry = computed(() => nowPlaying.value?.country ?? null)


  return { player, tracks, status, loaded, failed, load, nowPlaying, playingCountry }
}
