import { Readable } from "node:stream"
import log from "../../logger.js"
import { isLibrarySongId, isValidCatalogId } from "./appleClient.js"

/**
 * Handles `echovault-audio://apple/<trackId>?q=<quality>` requests as the
 * WebAudioBackend fallback (and direct HTTPS Range proxy for `i.…` uploads).
 *
 * When `echovault-engine` is active with `load_stream`, catalog tracks go
 * straight from `echovault-apple-helper` -> `echovault-engine` for bit-perfect
 * WASAPI/ALSA exclusive ALAC playback without touching Chromium `<audio>`.
 */
export async function buildAppleAudioResponse(
  rawUrl,
  rangeHeader,
  { getClient, getSidecar, ensureSidecar, getQualityPref }
) {
  let trackId = ""
  let quality = null
  try {
    const parsed = new URL(rawUrl)
    trackId = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
    quality = parsed.searchParams.get("q") || getQualityPref?.() || "hires"
  } catch {
    return new Response("Invalid Apple audio URL", { status: 400 })
  }

  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Accept-Ranges": "bytes",
  }

  // Personal / matched iCloud Music Library upload (unencrypted HTTPS file)
  if (isLibrarySongId(trackId)) {
    try {
      const client = getClient()
      const assetUrl = await client.getWebPlaybackUrl(trackId)
      const headers = {}
      if (rangeHeader) headers.Range = rangeHeader
      const upstream = await fetch(assetUrl, { headers })
      const resHeaders = {
        ...corsHeaders,
        "Content-Type": upstream.headers.get("content-type") || "audio/mp4",
      }
      const cl = upstream.headers.get("content-length")
      const cr = upstream.headers.get("content-range")
      if (cl) resHeaders["Content-Length"] = cl
      if (cr) resHeaders["Content-Range"] = cr
      return new Response(upstream.body, {
        status: upstream.status,
        headers: resHeaders,
      })
    } catch (err) {
      log.error(`appleStream :: upload proxy failed for ${trackId}:`, err.message)
      return new Response(err.message || "Upstream error", { status: 502 })
    }
  }

  if (!isValidCatalogId(trackId)) {
    return new Response("Invalid Apple track ID", { status: 400 })
  }

  let sidecar = getSidecar?.()
  if ((!sidecar || sidecar.getState() !== "ready") && typeof ensureSidecar === "function") {
    try {
      sidecar = await ensureSidecar()
    } catch (err) {
      log.error(`appleStream :: sidecar start failed for ${trackId}:`, err.message)
    }
  }
  if (!sidecar || sidecar.getState() !== "ready") {
    return new Response("Apple Music FairPlay helper is not running", { status: 503 })
  }

  try {
    const client = getClient()
    const song = await client.getSong(trackId)
    log.info(`appleStream :: opening ${trackId} (q=${quality}, range=${rangeHeader || "none"})`)
    const opened = await sidecar.send("stream_open", {
      track_id: trackId,
      stream_url: song.enhancedHls || null,
      quality,
    })

    if (!opened?.stream_port || !opened?.token) {
      return new Response("Helper returned no stream endpoint", { status: 502 })
    }

    const streamUrl = `http://127.0.0.1:${opened.stream_port}/${encodeURIComponent(opened.token)}`
    const upstream = await fetch(streamUrl)
    const resHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "none",
      "Cache-Control": "no-store",
      "Content-Type": upstream.headers.get("content-type") || "audio/wav",
    }
    log.info(
      `appleStream :: streaming ${trackId} port=${opened.stream_port} codec=${opened.codec} sr=${opened.sample_rate} bits=${opened.bit_depth} status=${upstream.status}`
    )
    const body =
      upstream.body && typeof upstream.body.getReader === "function"
        ? upstream.body
        : Readable.toWeb(upstream.body)
    return new Response(body, {
      status: upstream.status,
      headers: resHeaders,
    })
  } catch (err) {
    log.error(`appleStream :: stream open failed for ${trackId}:`, err.message)
    return new Response(err.message || "Stream unavailable", { status: 502 })
  }
}
