import { describe, it, expect } from "vitest"
import { describeFormat } from "./audioFormat.js"

describe("describeFormat for server songs", () => {
  it("reads the container, since the path has no extension", () => {
    expect(describeFormat({ file_path: "server://1/x", container: "flac", bitDepth: 24, sampleRate: 96000 })).toMatchObject({ label: "Hi-Res", codec: "FLAC" })
  })
})
