import { describe, it, expect, beforeEach } from "vitest"
import { ref, nextTick } from "vue"
import { useTrackSort, SORT_FIELDS } from "./useTrackSort.js"

const tracks = [
  { title: "Bravo", artist: "Zeta", album: "M", duration: 200 },
  { title: "Alpha", artist: "Yankee", album: "N", duration: 100 },
  { title: "Charlie", artist: "Xray", album: "O", duration: 300 },
]

describe("useTrackSort", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("exposes the known sort fields", () => {
    expect(SORT_FIELDS).toEqual(["default", "name", "artist", "album", "duration", "format"])
  })

  it("defaults to unsorted 'default' field/asc direction when nothing is stored", () => {
    const { sortField, sortDirection, sortedTracks } = useTrackSort(ref(tracks), "sort-key")
    expect(sortField.value).toBe("default")
    expect(sortDirection.value).toBe("asc")
    expect(sortedTracks.value).toEqual(tracks)
  })

  it("restores a previously persisted sort field/direction", () => {
    localStorage.setItem("sort-key", JSON.stringify({ field: "artist", direction: "desc" }))
    const { sortField, sortDirection } = useTrackSort(ref(tracks), "sort-key")
    expect(sortField.value).toBe("artist")
    expect(sortDirection.value).toBe("desc")
  })

  it("sorts by title (mapped from the 'name' field) ascending", () => {
    const { sortedTracks, setSortField } = useTrackSort(ref(tracks), "sort-key")
    setSortField("name")
    expect(sortedTracks.value.map((t) => t.title)).toEqual(["Alpha", "Bravo", "Charlie"])
  })

  it("sorts by duration descending", () => {
    const { sortedTracks, setSortField, setSortDirection } = useTrackSort(ref(tracks), "sort-key")
    setSortField("duration")
    setSortDirection("desc")
    expect(sortedTracks.value.map((t) => t.duration)).toEqual([300, 200, 100])
  })

  it("does not mutate the source array", () => {
    const source = ref([...tracks])
    const { setSortField } = useTrackSort(source, "sort-key")
    setSortField("album")
    expect(source.value).toEqual(tracks)
  })

  it("persists field/direction changes to localStorage", async () => {
    const { setSortField, setSortDirection } = useTrackSort(ref(tracks), "sort-key")
    setSortField("album")
    setSortDirection("desc")
    await nextTick()
    expect(JSON.parse(localStorage.getItem("sort-key"))).toEqual({
      field: "album",
      direction: "desc",
    })
  })

  describe("sorting rules", () => {
    it("sorts numerically so 'Track 2' comes before 'Track 10'", () => {
      const list = ref([{ title: "Track 10" }, { title: "Track 2" }, { title: "Track 1" }])
      const { setSortField, sortedTracks } = useTrackSort(list, "k1")
      setSortField("name")
      expect(sortedTracks.value.map((x) => x.title)).toEqual(["Track 1", "Track 2", "Track 10"])
    })

    it("puts tracks with a missing value last in either direction", () => {
      const list = ref([{ title: "B" }, { title: "" }, { title: "A" }, { title: null }])
      const { setSortField, setSortDirection, sortedTracks } = useTrackSort(list, "k2")
      setSortField("name")
      expect(sortedTracks.value.map((x) => x.title).slice(0, 2)).toEqual(["A", "B"])
      setSortDirection("desc")
      expect(sortedTracks.value.map((x) => x.title).slice(0, 2)).toEqual(["B", "A"])
    })

    it("sorts by format: hi-res, then lossless, then lossy", () => {
      const list = ref([
        { title: "m", file_path: "/a.mp3" },
        { title: "f", file_path: "/b.flac" },
        { title: "h", file_path: "/c.flac", bitDepth: 24, sampleRate: 96000 },
      ])
      const { setSortField, sortedTracks } = useTrackSort(list, "k3")
      setSortField("format")
      expect(sortedTracks.value.map((x) => x.title)).toEqual(["h", "f", "m"])
    })

    it("toggleSort starts a new column ascending and flips the same column", () => {
      const { sortField, sortDirection, toggleSort } = useTrackSort(ref([]), "k4")
      toggleSort("artist")
      expect([sortField.value, sortDirection.value]).toEqual(["artist", "asc"])
      toggleSort("artist")
      expect(sortDirection.value).toBe("desc")
      toggleSort("album")
      expect([sortField.value, sortDirection.value]).toEqual(["album", "asc"])
    })
  })
})
