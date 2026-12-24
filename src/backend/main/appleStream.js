import log from "../../logger.js"
import { isLibrarySongId } from "./appleClient.js"

/**
 * `echovault-audio://apple/<id>`: personal and matched library uploads, which are
 * unencrypted files. Catalog tracks go through `apple-enc/` (applePlayback.js).
 */
export async function buildAppleAudioResponse(rawUrl, range, { getClient, fetchImpl = fetch }) {
  let trackId = ""
  try {
    trackId = decodeURIComponent(new URL(rawUrl).pathname.replace(/^\/+/, ""))
  } catch {
    return new Response("Invalid Apple audio URL", { status: 400 })
  }
  if (!isLibrarySongId(trackId)) return new Response("Invalid Apple track ID", { status: 400 })

  try {
    const assetUrl = await getClient().getWebPlaybackUrl(trackId)
    const upstream = await fetchImpl(assetUrl, { headers: range ? { Range: range } : {} })
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "bytes",
      "Content-Type": upstream.headers.get("content-type") || "audio/mp4",
    }
    for (const name of ["Content-Length", "Content-Range"]) {
      const value = upstream.headers.get(name)
      if (value) headers[name] = value
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (err) {
    log.error(`appleStream :: upload proxy failed for ${trackId}:`, err.message)
    return new Response(err.message || "Upstream error", { status: 502 })
  }
}
