import { defineStore } from "pinia"
import { ref } from "vue"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"

/**
 * Drives the mp3 -> flac enhancement flow from the renderer.
 * Live progress arrives via the `enhance:progress` IPC event; the terminal
 * result (success/cancel/error) comes back from the enhanceTrack invoke itself.
 */
export const useEnhanceStore = defineStore("enhance", () => {
  // trackId -> { phase: "starting"|"download"|"enhance", pct: number|null, message }
  const progress = ref({})
  // bumped on every successful enhancement so list views can reload themselves
  const completedCount = ref(0)

  // trackId -> title, so the done toast can name the track
  const titles = new Map()

  let progressWired = false
  function wireProgress() {
    if (progressWired || !window.api?.onEnhanceProgress) return
    progressWired = true
    window.api.onEnhanceProgress((d) => {
      // ignore queue jobs (e.g. Studio) that were not started through enhance()
      if (!titles.has(d.trackId)) return
      progress.value = {
        ...progress.value,
        [d.trackId]: { phase: d.phase, pct: d.pct, message: d.message },
      }
    })
    window.api.onEnhanceDone?.((d) => {
      // only tracks started via enhance() react; the queue store owns completedCount
      if (!progress.value[d.trackId]) return
      const title = titles.get(d.trackId)
      clear(d.trackId)
      window.api.showToast?.(`"${title || "Track"}" enhanced.`, "success")
    })
    window.api.onEnhanceError?.((d) => {
      if (!progress.value[d.trackId]) return
      clear(d.trackId)
      if (d.canceled) return // canceled/removed in the Studio: no error toast
      window.api.showToast?.(d.error || "Enhancement failed.", "error")
    })
  }

  function clear(trackId) {
    const next = { ...progress.value }
    delete next[trackId]
    progress.value = next
    titles.delete(trackId)
  }

  function isEnhancing(trackId) {
    return !!progress.value[trackId]
  }

  async function enhance(track) {
    // defence in depth: the UI disables Enhance for ineligible tracks
    if (!getEnhanceEligibility(track).ok) return
    wireProgress()
    if (progress.value[track.id]) return // already running
    titles.set(track.id, track.title)

    progress.value = {
      ...progress.value,
      [track.id]: { phase: "starting", pct: null, message: "Starting…" },
    }

    let res
    try {
      res = await window.api.enhanceTrack(track.id)
    } catch (err) {
      window.api.showToast?.("Enhancement failed to start.", "error")
      window.api.error?.(`enhance store :: ${err?.message || err}`)
      clear(track.id)
      return
    }

    // queued: progress/done/error events settle it later
    if (res?.queued) return

    clear(track.id)

    if (res?.success) {
      completedCount.value++
      window.api.showToast?.(
        `"${track.title || "Track"}" enhanced.`,
        "success"
      )
    } else if (res?.canceled) {
      // user declined the download prompt — stay silent
    } else {
      window.api.showToast?.(res?.error || "Enhancement failed.", "error")
    }
  }

  return { progress, completedCount, enhance, isEnhancing }
})
