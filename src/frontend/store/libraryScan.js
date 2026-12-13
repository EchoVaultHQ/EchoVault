import { defineStore } from "pinia"
import { ref, computed } from "vue"

/**
 * Drives the Add Folder / Rescan Library progress UI. Live progress arrives
 * via the `library:scan-progress` IPC event; the terminal result (updated
 * folder list) comes back from the addFolder/rescanLibrary invoke itself.
 */
export const useLibraryScanStore = defineStore("libraryScan", () => {
  // null when idle; otherwise { phase, current, total, pct, message, folderPath }
  const progress = ref(null)
  // outcome of the last scan ({ phase, checked, total, added, canceled, unreachable[] }) until dismissed
  const result = ref(null)
  // overlap notices from Add Folder ([{ path, kind: duplicate|inside|contains, other }])
  const warnings = ref([])

  let progressWired = false
  function wireProgress() {
    if (progressWired || !window.api?.onLibraryScanProgress) return
    progressWired = true
    window.api.onLibraryScanProgress((d) => {
      progress.value = d
    })
    window.api.onLibraryScanResult?.((d) => {
      result.value = d
    })
    window.api.onLibraryFolderWarnings?.((d) => {
      warnings.value = d ?? []
    })
  }

  const isScanning = computed(() => progress.value !== null)

  function isFolderScanning(folderPath) {
    return progress.value?.folderPath === folderPath
  }

  // Called synchronously the instant the user clicks - covers the brief
  // pre-count window on the backend before the first real event lands.
  function start(phase) {
    wireProgress()
    result.value = null
    warnings.value = []
    progress.value = { phase, current: 0, total: 0, pct: 0, message: null, folderPath: null }
  }

  function clear() {
    progress.value = null
  }

  function dismissResult() {
    result.value = null
    warnings.value = []
  }

  async function cancel() {
    try {
      await window.api.cancelLibraryScan?.()
    } catch (err) {
      window.api.error?.(`libraryScan store :: cancel failed: ${err?.message ?? err}`)
    }
  }

  return { progress, result, warnings, isScanning, isFolderScanning, wire: wireProgress, start, clear, dismissResult, cancel }
})
