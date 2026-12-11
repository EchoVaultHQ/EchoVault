import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { once } from "node:events"
import { buildAudioResponse as buildResponse } from "./audioStream.js"

async function readAll(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

describe("buildAudioResponse", () => {
  let dir
  let bodies

  // Streams open their file lazily. A test that never reads the body would
  // otherwise leave one pending, and removing the temp dir in afterEach turns
  // that into an uncaught ENOENT that fails the whole run (seen on CI, where
  // the open is slower than on a dev machine). Close whatever a test leaves.
  const buildAudioResponse = async (...args) => {
    const response = await buildResponse(...args)
    if (response.body) bodies.push(response.body)
    return response
  }
  const content = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251))

  beforeEach(() => {
    bodies = []
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-stream-"))
  })
  afterEach(async () => {
    // Destroying a stream that is still opening doesn't cancel the open, so
    // wait for it to close, and swallow the ENOENT it may report once the
    // directory below is gone.
    for (const body of bodies) {
      body.on("error", () => {})
      if (!body.closed) {
        const closed = once(body, "close")
        body.destroy()
        await closed
      }
    }
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const write = (name, data = content) => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, data)
    return file
  }

  describe("success", () => {
    it("serves the whole file with 200 when there is no Range header", async () => {
      const r = await buildAudioResponse(write("a.mp3"), null)

      expect(r.status).toBe(200)
      expect(r.headers["Content-Length"]).toBe("1000")
      expect(r.headers["Content-Type"]).toBe("audio/mpeg")
      expect(r.headers["Accept-Ranges"]).toBe("bytes")
      expect(r.headers["Access-Control-Allow-Origin"]).toBe("*")
      expect((await readAll(r.body)).equals(content)).toBe(true)
    })

    it("serves a byte range with 206 and a matching Content-Range", async () => {
      const r = await buildAudioResponse(write("a.mp3"), "bytes=100-199")

      expect(r.status).toBe(206)
      expect(r.headers["Content-Range"]).toBe("bytes 100-199/1000")
      expect(r.headers["Content-Length"]).toBe("100")
      expect((await readAll(r.body)).equals(content.subarray(100, 200))).toBe(true)
    })

    it("serves the LAST N bytes for a suffix range (bytes=-N)", async () => {
      const r = await buildAudioResponse(write("a.mp3"), "bytes=-50")

      expect(r.status).toBe(206)
      expect(r.headers["Content-Range"]).toBe("bytes 950-999/1000")
      expect((await readAll(r.body)).equals(content.subarray(950))).toBe(true)
    })

    it("answers an unsatisfiable range with 416 and the file size", async () => {
      const r = await buildAudioResponse(write("a.mp3"), "bytes=999-100")

      expect(r.status).toBe(416)
      expect(r.headers["Content-Range"]).toBe("bytes */1000")
      expect(r.body).toBeNull()
    })

    it("falls back to application/octet-stream for an unknown extension", async () => {
      const r = await buildAudioResponse(write("a.xyz"), null)
      expect(r.headers["Content-Type"]).toBe("application/octet-stream")
    })

    it("serves an empty file with 200 and no bytes", async () => {
      const r = await buildAudioResponse(write("empty.wav", Buffer.alloc(0)), null)

      expect(r.status).toBe(200)
      expect(r.headers["Content-Length"]).toBe("0")
      expect((await readAll(r.body)).length).toBe(0)
    })
  })

  describe("failure (never throws; returns a status the player can act on)", () => {
    it("404s for a file that doesn't exist", async () => {
      const r = await buildAudioResponse(path.join(dir, "nope.mp3"), null)

      expect(r.status).toBe(404)
      expect(r.body).toBeNull()
      expect(r.error).toBeInstanceOf(Error)
    })

    it("404s for a directory instead of failing while streaming it", async () => {
      const r = await buildAudioResponse(dir, null)
      expect(r.status).toBe(404)
    })

    it("403s when the file isn't readable by this user", async () => {
      const file = write("locked.mp3")
      vi.spyOn(fs.promises, "stat").mockRejectedValueOnce(
        Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" })
      )

      const r = await buildAudioResponse(file, null)

      expect(r.status).toBe(403)
      expect(r.error.code).toBe("EACCES")
    })

    it("500s for any other filesystem error, with the error attached for logging", async () => {
      const file = write("odd.mp3")
      vi.spyOn(fs.promises, "stat").mockRejectedValueOnce(
        Object.assign(new Error("EIO: i/o error"), { code: "EIO" })
      )

      const r = await buildAudioResponse(file, null)

      expect(r.status).toBe(500)
      expect(r.error.code).toBe("EIO")
    })
  })
})
