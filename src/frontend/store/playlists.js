import { defineStore } from "pinia"
import { ref } from "vue"
import { parseServerPath } from "../utils/sourcePath.js"

// A new playlist goes to the server that has every picked song, else stays here.
export function homeFor(tracks) {
  const homes = new Set(tracks.map((t) => parseServerPath(t.file_path)?.serverId))
  return homes.size === 1 ? [...homes][0] : undefined
}

// Where a new, empty playlist can be saved; the server first, as it keeps things safe.
export function saveOn(servers, hereLabel) {
  const up = servers.filter((s) => s.status === "ok" || s.status === "syncing")
  return up.length ? [...up.map((s) => ({ value: s.id, label: s.name })), { value: 0, label: hereLabel }] : []
}

// The main process refuses songs a server's playlist cannot hold.
export const isNotOnServer = (err) => /not-on-server/.test(err?.message ?? "")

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

  async function createPlaylist(name, serverId) {
    const created = await (serverId ? window.api.createPlaylist(name, serverId) : window.api.createPlaylist(name))
    await loadPlaylists(true)
    return created
  }

  // something a smart playlist reads has changed
  async function refresh() {
    await loadPlaylists(true)
    version.value++
  }

  // creates, or with `id` rewrites, a smart playlist
  async function saveSmart(playlist) {
    const saved = await window.api.saveSmartPlaylist(playlist)
    await loadPlaylists(true)
    version.value++
    return saved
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

  async function reorder(playlistId, trackIds) {
    await window.api.reorderPlaylist(playlistId, trackIds)
    version.value++
  }

  async function createAndAdd(name, track, serverId) {
    const created = await createPlaylist(name, serverId)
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
    saveSmart,
    refresh,
    addTrack,
    removeTrack,
    reorder,
    createAndAdd,
    membershipFor,
    deletePlaylist,
    renamePlaylist,
  }
})
