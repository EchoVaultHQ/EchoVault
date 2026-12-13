import { describe, it, expect } from "vitest"
import { classifyEnhanceError, isEngineError } from "./enhanceErrors.js"

describe("classifyEnhanceError", () => {
  it.each([
    ["ENOSPC: no space left on device", "disk-full"],
    ["EACCES: permission denied", "permission"],
    ["getaddrinfo ENOTFOUND github.com", "offline"],
    ["sha256 mismatch for model.onnx", "checksum"],
    ["download failed: HTTP 404 for https://x", "download"],
    ["ERROR CORRUPT bad frame", "corrupt"],
    ["", "unknown"],
    ["something odd", "unknown"],
  ])("%s -> %s", (msg, code) => expect(classifyEnhanceError(msg)).toBe(code))

  it("flags only fetch/verify failures as engine errors", () => {
    expect(isEngineError("getaddrinfo ENOTFOUND")).toBe(true)
    expect(isEngineError("HTTP 404 download")).toBe(true)
    expect(isEngineError("ENOSPC")).toBe(false)
    expect(isEngineError("corrupt frame")).toBe(false)
  })
})
