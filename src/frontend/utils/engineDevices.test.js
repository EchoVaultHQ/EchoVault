import { describe, it, expect } from "vitest"
import { filterEngineDevices } from "./engineDevices.js"

const d = (id, name) => ({ id, name, is_default: false })

describe("filterEngineDevices", () => {
  it("collapses raw ALSA PCMs to one entry per real output", () => {
    const out = filterEngineDevices([
      d("alsa:null", "Discard"),
      d("alsa:default", "Default ALSA Output"),
      d("alsa:pipewire", "PipeWire"),
      d("alsa:sysdefault:CARD=JM98MAX", "JM98MAX, USB Audio"),
      d("alsa:front:CARD=JM98MAX,DEV=0", "JM98MAX, USB Audio"),
      d("alsa:surround51:CARD=JM98MAX,DEV=0", "JM98MAX, USB Audio"),
      d("alsa:hdmi:CARD=HDMI,DEV=0", "HDA ATI HDMI, HDMI 0"),
      d("alsa:hdmi:CARD=HDMI,DEV=2", "HDA ATI HDMI, AW2726DM"),
      d("alsa:sysdefault:CARD=Only", "Only Card"),
      d("alsa:plughw:CARD=0,DEV=0", "JM98MAX, USB Audio"),
    ])
    expect(out.map((x) => x.id)).toEqual([
      "alsa:front:CARD=JM98MAX,DEV=0",
      "alsa:hdmi:CARD=HDMI,DEV=2",
      "alsa:sysdefault:CARD=Only",
    ])
  })

  it("passes non-ALSA ids through", () => {
    expect(filterEngineDevices([d("wasapi:{abc}", "Speakers")])).toHaveLength(1)
  })
})
