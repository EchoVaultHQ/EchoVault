import { describe, it, expect } from "vitest"
import { isRemotePath, isYouTubePath, youtubeStreamUrl } from "./sourcePath.js"
import { describeFormat } from "./audioFormat.js"

describe("describeFormat for server songs", () => {
  it("reads the container, since the path has no extension", () => {
    expect(describeFormat({ file_path: "server://1/x", container: "flac", bitDepth: 24, sampleRate: 96000 })).toMatchObject({ label: "Hi-Res", codec: "FLAC" })
  })
})

describe("YouTube paths", () => {
  it("streams through the youtube route and counts as remote", () => {
    expect(youtubeStreamUrl("youtube://abcdefghijk")).toBe("echovault-audio://youtube/abcdefghijk")
    expect(isYouTubePath("youtube://abcdefghijk")).toBe(true)
    expect(isYouTubePath("/music/youtube.flac")).toBe(false)
    expect(isRemotePath("youtube://abcdefghijk")).toBe(true)
  })
})
