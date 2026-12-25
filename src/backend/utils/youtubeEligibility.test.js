import { describe, it, expect } from "vitest"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import { describeFormat } from "../../frontend/utils/audioFormat.js"

describe("a YouTube song", () => {
  const track = { file_path: "youtube://abcdefghijk", source: "youtube" }
  it("cannot be enhanced", () => {
    expect(getEnhanceEligibility(track)).toEqual({ ok: false, reason: "streaming" })
  })
  it("is labelled as lossy AAC", () => {
    expect(describeFormat(track)).toMatchObject({ tier: "lossy", codec: "AAC" })
  })
})
