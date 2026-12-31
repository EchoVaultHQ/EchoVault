import { describe, it, expect } from "vitest"
import { albumKey, albumOrder } from "./album.js"

const t = (file_path, extra = {}) => ({ file_path, album: "Hits", ...extra })

describe("album", () => {
  it("keeps same-named albums apart", () => {
    expect(albumKey(t("/m/abba/1.flac"))).not.toBe(albumKey(t("/m/queen/1.flac")))
    expect(albumKey(t("/m/x/1.flac", { album_artist: "ABBA" }))).not.toBe(
      albumKey(t("/m/x/2.flac", { album_artist: "Queen" }))
    )
  })

  it("reads Windows paths too", () => {
    expect(albumKey(t("C:\\m\\abba\\1.flac"))).not.toBe(albumKey(t("C:\\m\\queen\\1.flac")))
    expect(albumKey(t("C:\\m\\a\\CD1\\1.flac"))).toBe(albumKey(t("C:\\m\\a\\CD2\\1.flac")))
  })

  it("keeps disc folders and guest artists in one album", () => {
    expect(albumKey(t("/m/a/CD1/1.flac"))).toBe(albumKey(t("/m/a/Disc 2/1.flac")))
    expect(albumKey(t("/m/a/1.flac", { artist: "A" }))).toBe(albumKey(t("/m/a/2.flac", { artist: "A feat. B" })))
  })

  it("orders by disc, track, then file name, untagged last", () => {
    const list = [
      t("/m/z.flac"),
      t("/m/d2.flac", { disc_no: 2, track_no: 1 }),
      t("/m/b.flac", { track_no: 10 }),
      t("/m/a.flac", { track_no: 2 }),
    ]
    expect(list.sort(albumOrder).map((x) => x.file_path)).toEqual(["/m/a.flac", "/m/b.flac", "/m/z.flac", "/m/d2.flac"])
  })
})
