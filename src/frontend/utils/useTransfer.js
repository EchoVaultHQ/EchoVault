// Playlist files and library backups: run one, then say what happened.
import { ref } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { usePlaylistsStore } from "../store/playlists.js"

// shown by TransferReport.vue
export const report = ref(null)

const ERRORS = { "backup-newer": "newer", "backup-invalid": "notBackup", "file-too-large": "tooLarge" }
const label = (r) => (r.title ? [r.artist, r.title].filter(Boolean).join(" - ") : r.path)

export function useTransfer() {
  const { t } = useI18n()
  const router = useRouter()
  const playlists = usePlaylistsStore()
  const toast = (message, type) => document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } }))

  async function run(action, done) {
    try {
      const result = await action()
      if (!result.canceled) await done(result)
    } catch (err) {
      window.api.error?.(`transfer :: ${err?.message ?? err}`)
      const known = Object.keys(ERRORS).find((code) => err?.message?.includes(code))
      toast(t(`transfer.errors.${ERRORS[known] ?? "failed"}`), "error")
    }
  }

  async function refresh() {
    await playlists.loadPlaylists(true)
    await playlists.loadLikedCount(true)
    playlists.version++
  }

  return {
    exportPlaylist: (id) =>
      run(
        () => window.api.transfer.exportPlaylist(id),
        ({ written, skipped }) =>
          toast(t(skipped ? "transfer.exportedSkipped" : "transfer.exported", { written, skipped }), "success")
      ),

    importPlaylist: () =>
      run(
        () => window.api.transfer.importPlaylist(),
        async (result) => {
          await refresh()
          const values = { name: result.name, added: result.added, unmatched: result.unmatched.length }
          report.value = {
            title: t("transfer.importTitle"),
            message: t(result.playlistId ? "transfer.imported" : "transfer.nothingImported", values),
            lines: result.unmatched.map(label),
            folders: [],
          }
          if (result.playlistId) router.push(`/playlists/${result.playlistId}`)
        }
      ),

    exportBackup: () =>
      run(
        () => window.api.transfer.exportBackup(),
        (result) => toast(t("transfer.backedUp", result), "success")
      ),

    restoreBackup: () =>
      run(
        () => window.api.transfer.restoreBackup(),
        async (result) => {
          await refresh()
          const message = t("transfer.restored", { ...result, unmatched: result.unmatched.length })
          report.value = {
            title: t("transfer.restoreTitle"),
            message: result.failedLikes ? `${message} ${t("transfer.failedLikes", result)}` : message,
            lines: result.unmatched.map(label),
            folders: result.missingFolders,
          }
        }
      ),
  }
}
