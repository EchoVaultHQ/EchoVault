import { defineStore } from "pinia"
import { ref, computed } from "vue"

// UI state for the loudness scan (see src/backend/main/loudnessScan.js). The
// scan runs in the main process and is measured by the native engine; this
// store only starts and stops it, shows how far it got, and downloads the
// engine first when it is not there yet.
export const useLoudnessStore = defineStore("loudness", () => {
  const library = ref({ total: 0, scanned: 0, measured: 0 })
  const scan = ref({ phase: "idle", total: 0, done: 0, title: "", error: null })
  const engineSupported = ref(true)
  const engineInstalled = ref(false)
  const installing = ref(false)
  const installPct = ref(null)
  const message = ref("") // why the last start/reset did not go ahead
  let off = null

  const running = computed(() => scan.value.phase === "scanning" || scan.value.phase === "stopping")
  const busy = computed(() => running.value || installing.value)
  const pct = computed(() => (scan.value.total > 0 ? Math.min(100, Math.round((scan.value.done / scan.value.total) * 100)) : 0))

  function apply(state) {
    if (state) scan.value = state
  }

  async function refresh() {
    const s = await window.api.loudness.status()
    if (!s) return
    library.value = s.library
    scan.value = s.scan
    engineSupported.value = s.engineSupported
    engineInstalled.value = s.engineInstalled
  }

  /** Start listening for progress; call refresh() too. Safe to call twice. */
  function subscribe() {
    if (off) return
    off = window.api.loudness.onProgress((state) => {
      apply(state)
      // keep the "N of M measured" line current as results arrive, and when it ends
      if (state.phase !== "scanning") refresh().catch(() => {})
    })
  }

  function unsubscribe() {
    if (off) off()
    off = null
  }

  async function start() {
    if (busy.value) return false
    message.value = ""
    if (!engineInstalled.value) {
      installing.value = true
      installPct.value = 0
      const stopProgress = window.api.engine.onInstallProgress((p) => (installPct.value = p.pct))
      try {
        const installed = await window.api.engine.install()
        if (!installed.ok) {
          message.value = installed.message || installed.code
          return false
        }
        engineInstalled.value = true
      } catch (err) {
        message.value = err.message || String(err)
        return false
      } finally {
        stopProgress()
        installing.value = false
        installPct.value = null
      }
    }
    const r = await window.api.loudness.start()
    if (!r.ok) {
      message.value = r.message || r.code
      return false
    }
    await refresh()
    return true
  }

  async function cancel() {
    await window.api.loudness.cancel()
  }

  async function reset() {
    if (busy.value) return false
    message.value = ""
    const r = await window.api.loudness.reset()
    if (!r.ok) {
      message.value = r.code
      return false
    }
    await refresh()
    return true
  }

  return {
    library, scan, engineSupported, engineInstalled, installing, installPct, message,
    running, busy, pct,
    refresh, subscribe, unsubscribe, start, cancel, reset,
  }
})
