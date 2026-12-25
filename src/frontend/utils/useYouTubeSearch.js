import { ref, watch } from "vue"

// YouTube Music results for a query ref, kept apart from the local search so a
// slow or failing request never holds local results back. No account needed.
export function useYouTubeSearch(queryRef) {
  const songs = ref([])
  const albums = ref([])
  const artists = ref([])
  const loading = ref(false)
  const failed = ref("") // "" | "unreachable" | "failed"
  let seq = 0

  async function run() {
    const mine = ++seq
    const q = (queryRef.value || "").trim()
    songs.value = []
    albums.value = []
    artists.value = []
    failed.value = ""
    loading.value = Boolean(q && window.api.youtube)
    if (!loading.value) return
    // extras: a failure here leaves the songs alone
    window.api.youtube
      .searchOthers?.(q)
      .then((reply) => {
        if (mine !== seq || !reply?.ok) return
        albums.value = reply.data.albums
        artists.value = reply.data.artists
      })
      .catch(() => {})
    const reply = await window.api.youtube.search(q).catch(() => ({ ok: false }))
    if (mine !== seq) return
    loading.value = false
    if (reply.ok) songs.value = reply.tracks
    else failed.value = reply.error === "unreachable" ? "unreachable" : "failed"
  }

  watch(queryRef, run, { immediate: true })
  return { songs, albums, artists, loading, failed, retry: run }
}
