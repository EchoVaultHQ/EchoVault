import { isServerPath, isYouTubePath } from "./sourcePath.js"
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { usePlayerStore } from "../store/player.js"
import { describeFormat } from "./audioFormat.js"
import { buildSignalPath } from "./signalPath.js"

// Shared view-model for the signal path: the chip label and the ordered stages.
// Used by the chip itself and by the in-bar readout so they never disagree.
export function useSignalStages() {
  const { t } = useI18n()
  const player = usePlayerStore()

  const format = computed(() => describeFormat(player.currentTrack))

  // "FLAC 16/44.1" when the file says so, "MP3 320k" for lossy, else just the codec
  const chipLabel = computed(() => {
    const trk = player.currentTrack
    const f = format.value
    if (f.tier === "lossless" || f.tier === "hires") {
      if (trk?.bitDepth && trk?.sampleRate) return `${f.codec} ${trk.bitDepth}/${+(trk.sampleRate / 1000).toFixed(1)}`
      return f.codec
    }
    const kbps = /^(\d+) kbps$/.exec(f.detail)
    return kbps ? `${f.codec} ${kbps[1]}k` : f.codec
  })

  const outputName = computed(() => {
    const device = player.outputDevices?.find((d) => d.deviceId === player.outputDeviceId)
    return player.outputDeviceId && device?.label ? device.label : t("signal.defaultDevice")
  })

  const stages = computed(() => {
    const trk = player.currentTrack
    const isApple =
      trk?.source === "apple" ||
      (typeof trk?.file_path === "string" && trk.file_path.startsWith("apple://"))
    return buildSignalPath(trk, {
      eqEnabled: player.eqEnabled,
      eqPreset: player.eqPreset === "Custom" ? t("signal.customEq") : player.eqPreset,
      outputName: outputName.value,
      outputRate: player.outputSampleRate,
      engine: isApple ? "apple-web" : isServerPath(trk?.file_path) || isYouTubePath(trk?.file_path) ? "web" : player.playbackEngine,
      engineVersion: player.engineInfo?.version || "",
      gain: { volumePct: Math.round((player.volume ?? 1) * 100), normalized: !!player.normalizationEnabled },
    })
  })

  return { format, chipLabel, stages }
}
