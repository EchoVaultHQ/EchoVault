import { describeFormat, isAppleCatalogPath } from "./audioFormat.js"

// Ordered playback stages for display: source file → optional EQ → output device.
// engine ("web" | "native") and gain ({ volumePct, normalized }) are optional extras:
// they say what else sits between the file and the speakers.
export function buildSignalPath(track, { eqEnabled, eqPreset, outputName, outputRate, outputNote, engine, engineVersion, gain }) {
  const fmt = describeFormat(track)
  if (fmt.tier === "unknown") return []
  // Protected audio never enters Web Audio: nothing shapes it but the volume.
  if (isAppleCatalogPath(track.file_path)) {
    eqEnabled = false
    gain = gain && { ...gain, normalized: false }
  } else if (engine === "apple-web") {
    engine = "web" // a library upload, on the ordinary web player
  }

  const stages = [
    {
      id: "source",
      labelKey: "signal.source",
      value: `${fmt.codec} ${fmt.detail}`.trim(),
    },
  ]
  if (engine) {
    const engineLabel =
      engine === "native"
        ? `echovault-engine${engineVersion ? ` ${engineVersion}` : ""}`
        : engine === "apple-web"
          ? "Widevine → Chromium audio"
          : "Chromium audio"
    stages.push({ id: "engine", labelKey: "signal.engine", value: engineLabel })
  }
  if (gain && (gain.normalized || gain.volumePct < 100)) {
    stages.push({
      id: "gain",
      labelKey: "signal.gain",
      value: gain.normalized ? "ReplayGain" : `${gain.volumePct}%`,
      noteKey: gain.normalized ? "signal.gainNormalized" : "signal.gainVolume",
      notePct: gain.volumePct,
    })
  }
  if (eqEnabled) stages.push({ id: "eq", labelKey: "signal.eq", value: eqPreset || "Flat" })
  stages.push({
    id: "output",
    labelKey: "signal.output",
    value: outputName || "—",
    // outputNote is a ready-made line (rate, depth, mode) from the engine's output_info.
    note: outputNote || (outputRate > 0 ? `${+(outputRate / 1000).toFixed(1)} kHz` : ""),
  })
  return stages
}
