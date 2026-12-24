import { describe, it, expect } from "vitest"
import { describePlaybackFailure } from "./playbackErrors.js"

const mediaError = (code, message) => ({ code, message })

describe("describePlaybackFailure", () => {
  it("says the file is missing when it can no longer be read, whatever the media error was", () => {
    const d = describePlaybackFailure({
      title: "Gone",
      missing: true,
      mediaError: mediaError(4, "DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed"),
    })
    expect(d.toast).toBe(`Track "Gone" can't be played — the file is missing or was moved.`)
    expect(d.reason).toBe("file missing")
    expect(d.kind).toBe("missing")
  })

  it("gives every failure a stable kind the UI can translate", () => {
    const kinds = [
      describePlaybackFailure({ title: "t", missing: false, mediaError: mediaError(3, "") }).kind,
      describePlaybackFailure({ title: "t", missing: false, mediaError: mediaError(2, "") }).kind,
      describePlaybackFailure({ title: "t", missing: false, mediaError: mediaError(4, "DECODER_ERROR_NOT_SUPPORTED") }).kind,
      describePlaybackFailure({ title: "t", missing: false, mediaError: null }).kind,
    ]
    expect(kinds).toEqual(["damaged", "unreadable", "unsupported", "unsupported"])
  })

  it("explains a demuxer open failure as a file that couldn't be opened and may be damaged", () => {
    const d = describePlaybackFailure({
      title: "Duende",
      missing: false,
      mediaError: mediaError(4, "DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed"),
    })
    expect(d.toast).toBe(`Track "Duende" can't be played — the file couldn't be opened and may be damaged.`)
    expect(d.reason).toBe("demuxer could not open the file")
  })

  it("explains a decode error as corrupted audio data", () => {
    const d = describePlaybackFailure({
      title: "Noisy",
      missing: false,
      mediaError: mediaError(3, "PIPELINE_ERROR_DECODE: audio decode failed"),
    })
    expect(d.toast).toBe(`Track "Noisy" can't be played — the audio data is corrupted.`)
    expect(d.reason).toBe("audio data could not be decoded")
  })

  it("explains a network/IO error as a file that couldn't be read, pointing at the drive", () => {
    const d = describePlaybackFailure({
      title: "Remote",
      missing: false,
      mediaError: mediaError(2, "PIPELINE_ERROR_READ: FFmpegDemuxer: data source error"),
    })
    expect(d.toast).toBe(
      `Track "Remote" can't be played — the file couldn't be read. Check that its drive is connected.`
    )
    expect(d.reason).toBe("file could not be read")
  })

  it.each([
    "DECODER_ERROR_NOT_SUPPORTED: audio codec not supported",
    "DEMUXER_ERROR_NO_SUPPORTED_STREAMS: FFmpegDemuxer: no supported streams",
  ])("explains %s as an unsupported format", (message) => {
    const d = describePlaybackFailure({ title: "Alac", missing: false, mediaError: mediaError(4, message) })
    expect(d.toast).toBe(`Track "Alac" can't be played — this audio format isn't supported.`)
    expect(d.reason).toBe("format not supported")
  })

  it("falls back to the generic message when the element reported nothing useful", () => {
    for (const me of [null, undefined, mediaError(4, "something else entirely"), mediaError(1, "aborted")]) {
      const d = describePlaybackFailure({ title: "Odd", missing: false, mediaError: me })
      expect(d.toast).toBe(`Track "Odd" can't be played — unsupported or corrupted format.`)
      expect(d.reason).toBe("unknown")
    }
  })
})

describe("Apple playback failures", () => {
  it.each([
    ["LICENSE_REFUSED", "refused", "subscription"],
    ["DRM_UNAVAILABLE", "drm", "Widevine"],
  ])("explains %s", (code, kind, word) => {
    const failure = describePlaybackFailure({ title: "T", missing: false, mediaError: { code, message: "x" } })
    expect(failure.kind).toBe(kind)
    expect(failure.toast).toContain(word)
  })
})
