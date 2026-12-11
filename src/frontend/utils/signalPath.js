import { describeFormat } from "./audioFormat.js"

// Ordered playback stages for display: source file → optional EQ → output device.
export function buildSignalPath(track, { eqEnabled, eqPreset, outputName, outputRate }) {
  const fmt = describeFormat(track)
  if (fmt.tier === "unknown") return []

  const stages = [
    {
      id: "source",
      labelKey: "signal.source",
      value: `${fmt.codec} ${fmt.detail}`.trim(),
    },
  ]
  if (eqEnabled) stages.push({ id: "eq", labelKey: "signal.eq", value: eqPreset || "Flat" })
  stages.push({
    id: "output",
    labelKey: "signal.output",
    value: outputName || "—",
    note: outputRate > 0 ? `${+(outputRate / 1000).toFixed(1)} kHz` : "",
  })
  return stages
}
