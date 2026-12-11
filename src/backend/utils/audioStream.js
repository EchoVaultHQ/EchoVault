import fs from "node:fs"
import path from "node:path"
import { parseRange } from "./httpRange.js"
import { audioMimeType } from "./audioFormats.js"
import { getSanitizedFlacLayout, readFlacRange } from "./flacHeader.js"

function statusForError(err) {
  if (err?.code === "ENOENT" || err?.code === "ENOTDIR") return 404
  if (err?.code === "EACCES" || err?.code === "EPERM") return 403
  return 500
}

/**
 * Everything the echovault-audio protocol needs to answer one request, as
 * plain data so it can be tested without Electron:
 * `{ status, headers, body, error? }` where `body` is a Node Readable (or null)
 * and `error` is set when the failure should be logged. Never throws.
 *
 * Seeking depends on this answering byte-range requests with a real 206;
 * without it every seek would re-fetch the file from byte 0.
 */
export async function buildAudioResponse(filePath, rangeHeader) {
  let stat
  try {
    stat = await fs.promises.stat(filePath)
  } catch (err) {
    return { status: statusForError(err), headers: {}, body: null, error: err }
  }
  if (!stat.isFile()) {
    return {
      status: 404,
      headers: {},
      body: null,
      error: Object.assign(new Error("not a file"), { code: "ENOENT" }),
    }
  }

  // FLACs with an embedded picture are served minus that block, since Chromium
  // refuses to open some malformed ones (see flacHeader.js). `flac` is null for
  // every other file, which are streamed straight from disk.
  const flac =
    path.extname(filePath).toLowerCase() === ".flac"
      ? getSanitizedFlacLayout(filePath)
      : null
  const fileSize = flac ? flac.size : stat.size

  const headers = {
    "Content-Type": audioMimeType(filePath) || "application/octet-stream",
    "Accept-Ranges": "bytes",
    // <audio> uses crossOrigin="anonymous" so its samples are AnalyserNode-readable
    "Access-Control-Allow-Origin": "*",
  }

  const range = parseRange(rangeHeader, fileSize)

  if (range.status === 416) {
    return {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${fileSize}` },
      body: null,
    }
  }

  if (range.status === 200) {
    return {
      status: 200,
      headers: { ...headers, "Content-Length": String(fileSize) },
      body: flac
        ? readFlacRange(flac, filePath, 0, fileSize - 1)
        : fs.createReadStream(filePath),
    }
  }

  return {
    status: 206,
    headers: {
      ...headers,
      "Content-Range": `bytes ${range.start}-${range.end}/${fileSize}`,
      "Content-Length": String(range.end - range.start + 1),
    },
    body: flac
      ? readFlacRange(flac, filePath, range.start, range.end)
      : fs.createReadStream(filePath, { start: range.start, end: range.end }),
  }
}
