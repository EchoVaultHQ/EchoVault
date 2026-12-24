import { describe, it, expect } from "vitest"
import { normalizeName, isSameAlbum, pickVariant } from "./motionArt.js"

describe("normalizeName", () => {
  it("ignores case, accents and edition suffixes", () => {
    expect(normalizeName("Beyoncé (Deluxe Edition)")).toBe(normalizeName("beyonce"))
    expect(normalizeName("Midnights - Single")).not.toBe("midnights")
    expect(normalizeName("Abbey Road [Remastered]")).toBe("abbey road")
  })
  it("keeps meaningful parentheses and Japanese text", () => {
    expect(normalizeName("1989 (Taylor's Version)")).not.toBe(normalizeName("1989"))
    expect(normalizeName("がらくた")).toBe("がらくた")
  })
})

describe("isSameAlbum", () => {
  const found = { name: "After Hours", artistName: "The Weeknd" }
  it("needs both album and artist to match", () => {
    expect(isSameAlbum({ album: "After Hours", artist: "The Weeknd" }, found)).toBe(true)
    expect(isSameAlbum({ album: "After Hours", artist: "The Weeknd feat. X" }, found)).toBe(true)
    expect(isSameAlbum({ album: "After Hours", artist: "Someone Else" }, found)).toBe(false)
    expect(isSameAlbum({ album: "After Hours II", artist: "The Weeknd" }, found)).toBe(false)
    expect(isSameAlbum({ album: "", artist: "" }, { name: "", artistName: "" })).toBe(false)
  })
})

describe("pickVariant", () => {
  const inf = (bw, size, codec, url) =>
    `#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=1,BANDWIDTH=${bw},CODECS="${codec}",RESOLUTION=${size}\n${url}`
  const base = "https://mvod.itunes.apple.com/a/master.m3u8"

  it("takes the lightest H.264 rendition at the largest size up to 1080p", () => {
    const master = [
      "#EXTM3U",
      inf(100, "486x486", "avc1.64001f", "small.m3u8"),
      inf(900, "1080x1080", "avc1.640020", "heavy.m3u8"),
      inf(500, "1080x1080", "avc1.640020", "light.m3u8"),
      inf(400, "1080x1080", "hvc1.2.2", "hevc.m3u8"),
      inf(800, "2160x2160", "avc1.640033", "huge.m3u8"),
    ].join("\n")
    expect(pickVariant(master, base)).toBe("https://mvod.itunes.apple.com/a/light.m3u8")
  })
  it("limits by width, so tall art is not capped by its height", () => {
    const master = ["664x886", "830x1106", "1080x1440"].map((s) => inf(5, s, "avc1.640020", `${s}.m3u8`)).join("\n")
    expect(pickVariant(master, base, 830)).toBe("https://mvod.itunes.apple.com/a/830x1106.m3u8")
  })
  it("returns null without an H.264 rendition", () => {
    expect(pickVariant(inf(1, "1080x1080", "hvc1.2", "h.m3u8"), base)).toBeNull()
    expect(pickVariant("", base)).toBeNull()
  })
})

describe("singles are not their title album", () => {
  it("does not cross-match either way", () => {
    const by = (name) => ({ name, artistName: "The Weeknd" })
    const want = (album) => ({ album, artist: "The Weeknd" })
    expect(isSameAlbum(want("Starboy - Single"), by("Starboy"))).toBe(false)
    expect(isSameAlbum(want("Starboy"), by("Starboy - Single"))).toBe(false)
    expect(isSameAlbum(want("Starboy - Single"), by("Starboy - Single"))).toBe(true)
  })
})
