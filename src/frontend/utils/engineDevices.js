// The native engine lists every raw ALSA PCM per card (surround*, iec958,
// plughw, hw:CARD=n, null, ...). Reduce that to one entry per real output so
// the picker matches the Standard list. Non-ALSA ids (WASAPI, CoreAudio) pass through.
// ponytail: heuristic on ALSA id/name shapes; drop once the engine filters itself.

const cardOf = (id) => id.match(/CARD=([^,]+)/)?.[1]

export function filterEngineDevices(devices) {
  const list = devices || []
  const framedCards = new Set(list.filter((d) => d.id.startsWith("alsa:front:")).map((d) => cardOf(d.id)))
  return list.filter((d) => {
    if (!d.id.startsWith("alsa:")) return true
    if (d.id.startsWith("alsa:front:")) return true
    // Cards without a front: PCM fall back to their sysdefault: one.
    if (d.id.startsWith("alsa:sysdefault:")) return !framedCards.has(cardOf(d.id))
    // Unplugged HDMI ports are named just "HDMI n"; connected ones carry the monitor name.
    if (d.id.startsWith("alsa:hdmi:")) return !/HDMI \d+$/.test(d.name)
    return false // default / pipewire / null / surround* / iec958 / hw / plughw
  })
}
