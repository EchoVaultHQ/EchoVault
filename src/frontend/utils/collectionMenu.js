// Right-click menu for anything that stands for songs: an album, artist, playlist or one track.
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { Play, ListStart, ListEnd, ListPlus, Disc3, User, FolderOpen } from "@lucide/vue"
import { useContextMenuStore } from "../store/contextMenu.js"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { albumRoute } from "./album.js"
import { artistEntries } from "./artistLinks.js"
import { isServerPath } from "./sourcePath.js"

export function useCollectionMenu() {
  const { t } = useI18n()
  const router = useRouter()
  const menu = useContextMenuStore()
  const player = usePlayerStore()
  const picker = usePlaylistPickerStore()

  /**
   * `load` returns the songs (or a promise of them). `track` adds the links of
   * a single song; `playing` leaves out what makes no sense for the current one.
   */
  return function openMenu(event, load, { track = null, playing = false } = {}) {
    const withSongs = (use) => async () => {
      const songs = await load()
      if (songs?.length) await use(songs)
    }
    const item = (key, label, icon, run) => ({ key, label: t(label), icon, run })
    const items = []
    if (!playing) {
      items.push(
        item("play", "playlist.play", Play, withSongs((songs) => player.playQueue(songs, 0))),
        item("play-next", "trackList.playNext", ListStart, withSongs((songs) => player.enqueueMany(songs, { next: true }))),
        item("add-to-queue", "trackList.addToQueue", ListEnd, withSongs((songs) => player.enqueueMany(songs)))
      )
    }
    items.push(item("add-to-playlist", "playlistPicker.title", ListPlus, withSongs((songs) => picker.show(songs))))
    if (track?.album) items.push(item("go-album", "trackList.goToAlbum", Disc3, () => router.push(albumRoute(track))))
    if (track?.artist_id) items.push(...artistEntries(t, router, track).map((entry) => ({ ...entry, icon: User })))
    if (track?.file_path && !isServerPath(track.file_path) && window.api.revealInFolder) {
      items.push(item("reveal", "trackList.showInFolder", FolderOpen, () => window.api.revealInFolder(track.file_path)))
    }
    menu.open(event, items)
  }
}
