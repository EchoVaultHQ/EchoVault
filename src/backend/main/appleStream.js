import { spawn as nodeSpawn } from "node:child_process"
import { Readable } from "node:stream"
import log from "../../logger.js"
import { isLibrarySongId, isValidCatalogId } from "./appleClient.js"
import { toWslPath } from "./appleSidecar.js"

/**
 * Bridge a loopback HTTP WAV stream inside WSL2 straight to a Web ReadableStream
 * over `wsl.exe` stdin/stdout so playback does not depend on WSL2 localhost port
 * forwarding, Windows Firewall rules, or VPN routing.
 */
function openWslStreamBridge(spawnInfo, port, token) {
  return new Promise((resolve, reject) => {
    const child = nodeSpawn(
      "wsl.exe",
      ["-d", spawnInfo.distro, "--", toWslPath(spawnInfo.binaryPath), "--connect-stream", String(port)],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    )
    let settled = false
    let stderrBuf = ""
    let closed = false

    const cleanup = () => {
      if (closed) return
      closed = true
      try { child.kill() } catch { /* ignore */ }
    }

    child.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8")
      if (stderrBuf.length > 2048) stderrBuf = stderrBuf.slice(-2048)
    })

    child.on("error", (err) => {
      if (!settled) {
        settled = true
        reject(err)
      }
    })

    child.on("exit", (code) => {
      if (!settled) {
        settled = true
        const msg = stderrBuf.trim() || `WSL2 stream bridge exited with code ${code}`
        reject(new Error(msg))
      }
    })

    // Wait for first audio bytes before resolving 200 OK so upstream decoder
    // errors surface as HTTP 502 instead of an empty audio stream.
    const onFirstData = (firstChunk) => {
      if (settled) return
      settled = true
      child.stdout.pause()
      const webStream = new ReadableStream({
        start(controller) {
          controller.enqueue(firstChunk)
          child.stdout.on("data", (chunk) => {
            try { controller.enqueue(chunk) } catch { cleanup() }
          })
          child.stdout.on("end", () => {
            try { controller.close() } catch { /* already closed */ }
          })
          child.stdout.on("error", (err) => {
            try { controller.error(err) } catch { /* already closed */ }
          })
          child.stdout.resume()
        },
        cancel() {
          cleanup()
        },
      })
      resolve(webStream)
    }

    child.stdout.once("data", onFirstData)
    child.stdin.write(`${token}\n`)
    child.stdin.end()
  })
}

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
  { getClient, getSidecar, ensureSidecar, getQualityPref, onStreamInfo }
) {
  let trackId = ""
  let quality = null
  let startMs = 0
  try {
    const parsed = new URL(rawUrl)
    trackId = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
    quality = parsed.searchParams.get("q") || getQualityPref?.() || "hires"
    // Seeking: the helper can open a stream at an offset (live streams have no byte ranges).
    const start = Number(parsed.searchParams.get("start"))
    if (Number.isFinite(start) && start > 0) startMs = Math.floor(start)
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
      ...(startMs > 0 ? { start_ms: startMs } : {}),
    })

    if (!opened?.stream_port || !opened?.token) {
      return new Response("Helper returned no stream endpoint", { status: 502 })
    }

    onStreamInfo?.({
      trackId,
      codec: opened.codec || "alac",
      sampleRate: opened.sample_rate || null,
      bitDepth: opened.bit_depth || null,
      channels: opened.channels || null,
      durationMs: opened.duration_ms || null,
    })

    const spawnInfo = sidecar.getSpawnInfo?.()
    const resHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "none",
      "Cache-Control": "no-store",
      "Content-Type": "audio/wav",
    }

    if (spawnInfo?.mode === "win-wsl2" && spawnInfo.binaryPath && spawnInfo.distro) {
      const body = await openWslStreamBridge(spawnInfo, opened.stream_port, opened.token)
      log.info(
        `appleStream :: streaming ${trackId} via WSL2 bridge port=${opened.stream_port} codec=${opened.codec} sr=${opened.sample_rate} bits=${opened.bit_depth}`
      )
      return new Response(body, { status: 200, headers: resHeaders })
    }

    const streamUrl = `http://127.0.0.1:${opened.stream_port}/${encodeURIComponent(opened.token)}`
    const upstream = await fetch(streamUrl)
    resHeaders["Content-Type"] = upstream.headers.get("content-type") || "audio/wav"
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
