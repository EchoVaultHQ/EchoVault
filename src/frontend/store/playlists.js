import { defineStore } from "pinia"
import { ref } from "vue"

export const usePlaylistsStore = defineStore("playlists", () => {
  const playlists = ref([])
  const loading = ref(false)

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
    try {
      const result = await window.api.getPlaylists()
      playlists.value = await Promise.all(result.map(attachCover))
    } catch (error) {
      console.error("playlists store :: failed to load playlists", error)
    } finally {
      loading.value = false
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
