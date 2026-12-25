import { defineStore } from "pinia"
import { computed, ref } from "vue"

// The signed-in listener's YouTube Music library, and the changes to it. The
// playlist methods match store/playlists.js so one dialog serves both.
export const useYouTubeLibrary = defineStore("youtubeLibrary", () => {
  const signedIn = ref(false)
  const likedIds = ref(new Set())
  const playlists = ref([])
  const albums = ref([])
  const artists = ref([])
  const error = ref("") // why the playlists could not be read
  let loading = null

  const api = () => window.api.youtube
  async function call(name, ...args) {
    const reply = await api()[name](...args)
    if (!reply.ok) throw Object.assign(new Error(`youtube ${name} failed`), { code: reply.error })
    return reply.data
  }

  async function read() {
    signedIn.value = Boolean((await api().status().catch(() => null))?.signedIn)
    if (!signedIn.value) return reset()
    const [liked, lists, kept] = await Promise.all([
      api().playlist("LM").catch(() => ({ ok: false })),
      api().playlists().catch(() => ({ ok: false })),
      call("saved").catch(() => null),
    ])
    if (liked.ok) likedIds.value = new Set(liked.tracks.map((t) => t.video_id))
    error.value = lists.ok ? "" : lists.error || "failed"
    if (lists.ok) playlists.value = lists.playlists
    if (lists.error === "signed-out") signedIn.value = false
    if (kept) ({ albums: albums.value, artists: artists.value } = kept)
  }

  // Shared by everyone who asks; `true` reads it all again.
  function load(again = false) {
    if (again) loading = null
    return (loading ??= (api() ? read() : Promise.resolve()).catch((err) => {
      loading = null // try again next time
      window.api?.warn?.(`youtube :: library load failed: ${err?.message || err}`)
    }))
  }

  function reset() {
    signedIn.value = false
    likedIds.value = new Set()
    playlists.value = []
    albums.value = []
    artists.value = []
    error.value = ""
    loading = null
  }

  const isLiked = (track) => likedIds.value.has(track?.video_id)

  async function setLiked(track, liked) {
    await call("rate", track.video_id, liked)
    const next = new Set(likedIds.value)
    if (liked) next.add(track.video_id)
    else next.delete(track.video_id)
    likedIds.value = next
  }

  const pickable = computed(() => playlists.value.map((p) => ({ id: p.id, name: p.title, coverUrl: p.cover || "" })))

  async function createPlaylist(name, videoIds = []) {
    const made = await call("createPlaylist", name, videoIds)
    playlists.value = [{ id: made.id, title: made.title }, ...playlists.value]
    return { id: made.id }
  }
  async function renamePlaylist(id, name) {
    await call("renamePlaylist", id, name)
    playlists.value = playlists.value.map((p) => (p.id === id ? { ...p, title: name } : p))
  }
  async function deletePlaylist(id) {
    await call("deletePlaylist", id)
    playlists.value = playlists.value.filter((p) => p.id !== id)
  }

  return {
    signedIn, likedIds, playlists, albums, artists, error, pickable,
    load, reset, isLiked, setLiked, createPlaylist, renamePlaylist, deletePlaylist,
    loadPlaylists: () => load(),
    // Which lists already hold a song would mean reading every one of them.
    membershipFor: async () => new Set(),
    addTrack: (id, track) => call("addToPlaylist", id, [track.video_id]),
    removeTrack: (id, track) => call("removeFromPlaylist", id, [track.video_id]),
    createAndAdd: (name, track) => createPlaylist(name, [track.video_id]),
    setAlbumSaved: async (id, saved) => (await call("saveAlbum", id, saved), load(true)),
    setFollowed: async (channelId, followed) => (await call("follow", channelId, followed), load(true)),
  }
})
