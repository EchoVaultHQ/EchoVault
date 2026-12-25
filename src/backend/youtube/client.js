// The only file that knows InnerTube (through youtubei.js).
import { Constants, Innertube } from "youtubei.js"

// Guest clients whose stream urls need no deciphering and no proof-of-origin
// token. Only VISIONOS serves past the first megabyte; IOS covers a track's
// start when VISIONOS refuses it.
export const CLIENTS = ["VISIONOS", "IOS"]

const createGuest = () => Innertube.create({ retrieve_player: false })

function failure(err) {
  const offline = err?.name === "TimeoutError" || (err instanceof TypeError && /fetch/i.test(err.message))
  return Object.assign(new Error(err?.message || "YouTube refused the request"), {
    code: offline ? "unreachable" : "unavailable",
  })
}

// Artwork urls name their own size; ask for one big enough for the player.
function artwork(thumbnails = []) {
  const largest = [...thumbnails].sort((a, b) => b.width - a.width)[0]
  return largest ? largest.url.replace(/=w\d+-h\d+/, "=w544-h544") : null
}

export function toTrack(item) {
  return {
    file_path: `youtube://${item.id}`,
    source: "youtube",
    video_id: item.id,
    title: item.title || "",
    // joined as the music servers join them
    artist: (item.artists ?? item.authors ?? []).map((a) => a.name).join(" • "),
    album: item.album?.name || "",
    duration: item.duration?.seconds || 0,
    cover: artwork(item.thumbnails),
  }
}

// One session, created on first use. A failed creation is not kept.
function once(create) {
  let pending = null
  return () =>
    (pending ??= create().catch((err) => {
      pending = null
      throw err
    }))
}

export function createYouTube({ createInnertube = createGuest } = {}) {
  const guest = once(createInnertube)

  async function search(query) {
    const text = String(query ?? "").trim()
    if (!text) return []
    try {
      const result = await (await guest()).music.search(text, { type: "song" })
      return (result.contents ?? [])
        .flatMap((shelf) => shelf.contents ?? [])
        .filter((item) => item.id)
        .map(toTrack)
    } catch (err) {
      throw failure(err)
    }
  }

  async function resolve(videoId, { skip = [] } = {}) {
    let last = new Error("no client left to ask")
    for (const client of CLIENTS.filter((c) => !skip.includes(c))) {
      try {
        const info = await (await guest()).getBasicInfo(videoId, { client })
        const format = info.chooseFormat({ type: "audio", quality: "best", format: "mp4" })
        if (!format.url || !format.content_length) throw new Error(`${client} gave no direct stream`)
        return {
          url: format.url,
          userAgent: Constants.CLIENTS[client].USER_AGENT,
          length: format.content_length,
          mime: format.mime_type.split(";")[0],
          client,
        }
      } catch (err) {
        last = err
      }
    }
    throw failure(last)
  }

  return { search, resolve }
}
