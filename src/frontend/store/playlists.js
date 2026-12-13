import { defineStore } from "pinia"
import { ref } from "vue"

export const usePlaylistsStore = defineStore("playlists", () => {
  const playlists = ref([])
  const loading = ref(false)
  const error = ref(false) // the last load failed
  const likedCount = ref(null)
  let likedFetchedAt = 0

  async function attachCover(playlist) {
    if (playlist.cover) {
      const url = playlist.cover.startsWith("/")
        ? `echovault://${playlist.cover}`
        : `echovault:///${playlist.cover}`
      return { ...playlist, coverUrl: url }
    }
    return { ...playlist, coverUrl: null }
  }

  async function loadPlaylists(force = false) {
    if (playlists.value.length && !force) return
    loading.value = true
    error.value = false
    try {
      const result = await window.api.getPlaylists()
      playlists.value = await Promise.all(result.map(attachCover))
    } catch (err) {
      error.value = true
      window.api.error?.(`playlists store :: failed to load playlists: ${err?.message ?? err}`)
    } finally {
      loading.value = false
    }
  }

  // Liked Songs has no row in the playlists table, so its count comes from the liked list.
  // Cached for 30 s: likes change from many screens and this is only a tooltip.
  async function loadLikedCount(force = false) {
    if (!force && Date.now() - likedFetchedAt < 30000) return
    likedFetchedAt = Date.now()
    try {
      const liked = await window.api.getLikedTracks()
      likedCount.value = Array.isArray(liked) ? liked.length : null
    } catch (err) {
      window.api.error?.(`playlists store :: failed to count liked songs: ${err?.message ?? err}`)
    }
  }

  // Bumped on every membership change so open pages can refetch their tracks.
  const version = ref(0)

  async function createPlaylist(name) {
    const created = await window.api.createPlaylist(name)
    await loadPlaylists(true)
    return created
  }

  async function addTrack(playlistId, track) {
    await window.api.addTrackToPlaylist(playlistId, track.id)
    await loadPlaylists(true)
    version.value++
  }

  async function removeTrack(playlistId, track) {
    await window.api.removeTrackFromPlaylist(playlistId, track.id)
    await loadPlaylists(true)
    version.value++
  }

  async function createAndAdd(name, track) {
    const created = await createPlaylist(name)
    await addTrack(created.id, track)
    return created
  }

  async function membershipFor(track) {
    return new Set(await window.api.getPlaylistIdsForTrack(track.id))
  }

  async function deletePlaylist(id) {
    await window.api.deletePlaylist(id)
    await loadPlaylists(true)
  }

  async function renamePlaylist(id, name) {
    await window.api.updatePlaylist(id, name)
    await loadPlaylists(true)
  }

  return {
    playlists,
    loading,
    error,
    likedCount,
    loadLikedCount,
    version,
    loadPlaylists,
    createPlaylist,
    addTrack,
    removeTrack,
    createAndAdd,
    membershipFor,
    deletePlaylist,
    renamePlaylist,
  }
})
