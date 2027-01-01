import path from "path"
import { describe, it, expect } from "vitest"
import { buildM3u, parseM3u } from "./m3u.js"

const base = path.resolve("/music")
const at = (...p) => path.join(base, ...p)

describe("buildM3u", () => {
  it("writes relative paths under the export folder, absolute elsewhere, and comments what has no file", () => {
    const text = buildM3u({
      name: "Mix",
      baseDir: base,
      entries: [
        { path: at("a", "one.flac"), title: "One", artist: "A", duration: 61.4 },
        { path: path.resolve("/other/two.mp3"), title: "Two\nlines", artist: null, duration: null },
        { path: at("#3.mp3"), title: "Three", artist: "C", duration: 3 },
        { path: null, title: "Cloud", artist: "D", duration: 3 },
      ],
    })
    expect(text.split("\n")).toEqual([
      "#EXTM3U",
      "#PLAYLIST:Mix",
      "#EXTINF:61,A - One",
      "a/one.flac",
      "#EXTINF:-1,Two lines",
      path.resolve("/other/two.mp3"),
      "#EXTINF:3,C - Three",
      "./#3.mp3",
      "# Not a local file: D - Cloud",
      "",
    ])
  })
})

describe("parseM3u", () => {
  it("reads BOM, CRLF, relative paths, backslashes and file:// URLs", () => {
    const text = "\uFEFF#EXTM3U\r\n#PLAYLIST:Road\r\n#EXTINF:61,A - One - Live\r\na\\one.flac\r\n\r\nfile:///music/two%20x.mp3\r\n"
    expect(parseM3u(Buffer.from(text), base)).toEqual({
      name: "Road",
      entries: [
        { path: at("a", "one.flac"), artist: "A", title: "One - Live", duration: 61 },
        { path: path.resolve("/music/two x.mp3"), artist: null, title: null, duration: null },
      ],
    })
  })

  it("falls back to Windows-1252", () => {
    const parsed = parseM3u(Buffer.from("caf\xe9.mp3\n", "latin1"), base)
    expect(parsed.entries[0].path).toBe(at("café.mp3"))
  })
})
