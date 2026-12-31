// The only file that knows InnerTube (through youtubei.js).
import { Constants, Innertube, YTNodes } from "youtubei.js"

// Guest clients whose stream urls need no deciphering and no proof-of-origin
// token. Only VISIONOS serves past the first megabyte; IOS covers a track's
// start when VISIONOS refuses it.
export const CLIENTS = ["VISIONOS", "IOS"]

// Without a cookie the session is a guest one.
// The account's session also loads the player script: without it YouTube calls
// every song unplayable and gives nothing to record a play with.
const createSession = (cookie) => Innertube.create({ retrieve_player: Boolean(cookie), ...(cookie ? { cookie } : {}) })

const LIKED = /^(VL)?(LM|SE)$/ // liked songs have their own button; SE is saved episodes
const MAX_PAGES = 50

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

const thumbs = (item) => item.thumbnails ?? item.thumbnail?.contents ?? item.thumbnail

export function toTrack(item) {
  const cover = artwork(thumbs(item))
  const artistId = (item.artists ?? item.authors ?? []).find((a) => a.channel_id)?.channel_id
  return {
    ...(artistId ? { artist_id: artistId } : {}),
    file_path: `youtube://${item.id}`,
    source: "youtube",
    video_id: item.id,
    title: String(item.title ?? ""),
    // joined as the music servers join them
    artist: (item.artists ?? item.authors ?? []).map((a) => a.name).join(" • "),
    album: item.album?.name || "",
    duration: item.duration?.seconds || 0,
    cover,
    coverDataUrl: cover, // what the player, queue and mini player draw
  }
}

// A feed entry as a playable song or an openable card; anything else is null.
function toEntry(item) {
  const kind = item.item_type
  if (!item.id) return null
  if (kind === "song" || kind === "video") return { kind: "song", ...toTrack(item) }
  if (!["album", "playlist", "artist"].includes(kind)) return null
  return { kind, id: item.id, title: String(item.title ?? item.name ?? ""), subtitle: String(item.subtitle ?? ""), cover: artwork(thumbs(item)) }
}

// Playlist ids are read with a "VL" prefix and written without it.
function editable(id) {
  const bare = String(id).replace(/^VL/, "")
  if (/^(LM|SE)$/.test(bare)) throw Object.assign(new Error("that list cannot be edited"), { code: "unavailable" })
  return bare
}

// Titled shelves of songs and cards, without the ones left empty.
const toSections = (sections) =>
  sections
    .map((section) => ({
      title: String(section.header?.title ?? section.title ?? ""),
      items: [...(section.contents ?? [])].map(toEntry).filter(Boolean),
    }))
    .filter((section) => section.title && section.items.length)

async function allTracks(page) {
  const tracks = []
  for (let n = 0; page && n < MAX_PAGES; n++) {
    tracks.push(...(page.items ?? []).filter((item) => item.id).map(toTrack))
    page = page.has_continuation ? await page.getContinuation() : null
  }
  return tracks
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

export function createYouTube({ createInnertube = createSession, getCookie = () => null } = {}) {
  // YouTube caps some guest sessions at the first megabyte of every stream, so
  // a refused stream can ask for the session to be replaced.
  const newGuest = () => once(() => createInnertube())
  let guest = newGuest()
  let generation = 0
  let account = null // { cookie, session }

  // Only the library is read as the account: searching and playing stay guest.
  async function asAccount(read) {
    const cookie = getCookie()
    if (!cookie) {
      account = null
      throw Object.assign(new Error("not signed in"), { code: "signed-out" })
    }
    if (account?.cookie !== cookie) account = { cookie, session: once(() => createInnertube(cookie)) }
    try {
      return await read(await account.session())
    } catch (err) {
      if (/status code 40[13]/.test(err?.message)) throw Object.assign(new Error(err.message), { code: "signed-out" })
      throw failure(err)
    }
  }

  // who is signed in, for the Connectors page: the channel handle, else the name
  const accountName = () =>
    asAccount(async (yt) => {
      const all = await yt.account.getInfo(true)
      const current = all.find((a) => a.is_selected) ?? all[0]
      return [current?.channel_handle, current?.account_name].map((text) => text?.toString()).find((v) => v && v !== "N/A") ?? ""
    })

  const playlists = () =>
    asAccount(async (yt) => {
      // not yt.music.getLibrary(): it throws on any row it does not expect (an ItemSection), losing every playlist
      const browse = (args) => yt.actions.execute("/browse", { client: "YTMUSIC", parse: true, ...args })
      let page = await browse({ browseId: "FEmusic_library_landing" })
      const items = []
      for (let n = 0; page && n < MAX_PAGES; n++) {
        const lists = page.continuation_contents
          ? [page.continuation_contents]
          : (page.contents_memo?.getType(YTNodes.Grid, YTNodes.MusicShelf) ?? [])
        items.push(...lists.flatMap((list) => list.items ?? list.contents ?? []))
        const continuation = lists.find((list) => list.continuation)?.continuation
        page = continuation ? await browse({ continuation }) : null
      }
      return items
        .filter((item) => item.item_type === "playlist" && item.id && !LIKED.test(item.id))
        .map((item) => ({
          id: item.id,
          title: item.title.toString(),
          subtitle: String(item.subtitle ?? ""),
          cover: artwork(thumbs(item)),
        }))
    })

  const playlist = (id) => asAccount(async (yt) => allTracks(await yt.music.getPlaylist(String(id))))

  async function asGuest(read) {
    try {
      return await read(await guest())
    } catch (err) {
      throw failure(err)
    }
  }

  // What a listener with no library of their own can browse.
  const explore = () =>
    asGuest(async (yt) => {
      const feeds = await Promise.allSettled([yt.music.getHomeFeed(), yt.music.getExplore()])
      if (feeds.every((f) => f.status === "rejected")) throw feeds[0].reason
      return toSections(feeds.flatMap((f) => f.value?.sections ?? []))
    })

  // A public album or playlist from explore.
  const collection = (id, kind) =>
    asGuest(async (yt) => {
      if (kind !== "album") return allTracks(await yt.music.getPlaylist(String(id)))
      const { header, contents = [] } = await yt.music.getAlbum(String(id))
      const cover = artwork(header?.thumbnail?.contents)
      const album = String(header?.title ?? "")
      const by = String(header?.strapline_text_one ?? "")
      return [...contents]
        .filter((item) => item.id)
        .map(toTrack)
        .map((track) => ({ ...track, artist: track.artist || by, album, cover, coverDataUrl: cover }))
    })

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

  async function resolve(videoId, { skip = [], stale } = {}) {
    if (stale === generation) {
      generation++
      guest = newGuest()
    }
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
          session: generation,
        }
      } catch (err) {
        last = err
      }
    }
    throw failure(last)
  }

  // Everything below writes to the listener's own account, as the Music client:
  // the library's own helpers send these as youtube.com.
  const send = (yt, path, body) => yt.actions.execute(path, { client: "YTMUSIC", ...body })
  const change = (path, body) => asAccount(async (yt) => (await send(yt, path, body), true))

  // YouTube can answer "ok" and still change nothing.
  const refused = () => new Error("YouTube did not make the change")
  const editPlaylist = async (id, action) => {
    const playlistId = editable(id)
    return asAccount(async (yt) => {
      const reply = await send(yt, "/browse/edit_playlist", { playlistId, actions: [action] })
      if (reply?.data?.status && reply.data.status !== "STATUS_SUCCEEDED") throw refused()
      return true
    })
  }

  const rate = (videoId, liked) => change(liked ? "/like/like" : "/like/removelike", { target: { videoId } })
  const addToPlaylist = async (id, videoIds) => {
    for (const videoId of videoIds) await editPlaylist(id, { action: "ACTION_ADD_VIDEO", addedVideoId: videoId })
    return true
  }
  const removeFromPlaylist = async (id, videoIds) => {
    for (const videoId of videoIds)
      await editPlaylist(id, { action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID", removedVideoId: videoId })
    return true
  }
  const renamePlaylist = (id, name) =>
    editPlaylist(id, { action: "ACTION_SET_PLAYLIST_NAME", playlistName: String(name).trim() })
  const deletePlaylist = async (id) => change("/playlist/delete", { playlistId: editable(id) })
  const createPlaylist = (title, videoIds = []) =>
    asAccount(async (yt) => {
      const { data } = await send(yt, "/playlist/create", { title: String(title).trim(), videoIds })
      if (!data?.playlistId) throw refused()
      return { id: `VL${data.playlistId}`, title: String(title).trim() }
    })
  const follow = (channelId, followed) =>
    change(followed ? "/subscription/subscribe" : "/subscription/unsubscribe", { channelIds: [channelId] })

  // Songs carry no year of their own: it is on the album they are from.
  const release = (videoId, title, artist) =>
    asGuest(async (yt) => {
      const result = await yt.music.search(`${title} ${artist}`, { type: "song" })
      const songs = (result.contents ?? []).flatMap((shelf) => shelf.contents ?? [])
      const name = String(title).toLowerCase()
      const song = songs.find((s) => s.id === videoId) ?? songs.find((s) => String(s.title).toLowerCase() === name)
      if (!song?.album?.id) return null
      const { header } = await yt.music.getAlbum(song.album.id)
      const year = String(header?.subtitle ?? "").match(/\b(19|20)\d{2}\b/)
      return { album: song.album.name ?? "", year: year ? Number(year[0]) : null }
    })

  // An album is saved as the playlist behind it.
  async function saveAlbum(albumId, saved) {
    const playlistId = await asGuest(async (yt) => new URL((await yt.music.getAlbum(String(albumId))).url).searchParams.get("list"))
    return change(saved ? "/like/like" : "/like/removelike", { target: { playlistId } })
  }

  async function reportPlay(videoId) {
    if (!getCookie()) return false
    return asAccount(async (yt) => (await (await yt.music.getInfo(videoId)).addToWatchHistory(), true))
  }

  // Read from their own pages: the library's parser fails on an empty one.
  const saved = () =>
    asAccount(async (yt) => {
      const read = async (browseId, kinds) => {
        const page = await send(yt, "/browse", { browseId, parse: true })
        const items = page.contents_memo?.getType(YTNodes.MusicTwoRowItem, YTNodes.MusicResponsiveListItem) ?? []
        return [...items].filter((item) => kinds.includes(item.item_type))
      }
      const albums = await read("FEmusic_liked_albums", ["album"])
      const artists = await read("FEmusic_library_corpus_artists", ["artist", "library_artist"])
      return {
        albums: albums.map(toEntry).filter(Boolean),
        artists: artists.map((item) => toEntry({ ...item, id: item.id, item_type: "artist", title: item.title ?? item.name, thumbnails: thumbs(item) })).filter(Boolean),
      }
    })

  const radio = (videoId) =>
    asGuest(async (yt) => {
      const panel = await yt.music.getUpNext(String(videoId), true)
      return [...(panel.contents ?? [])]
        .map((item) => item.primary ?? item)
        .filter((item) => item.video_id && item.video_id !== videoId)
        .map((item) => toTrack({ ...item, id: item.video_id, title: item.title?.toString(), album: item.album, artists: item.artists, thumbnail: item.thumbnail }))
    })

  // As the listener when signed in, so the page knows whether they follow.
  const artist = (id) =>
    (getCookie() ? asAccount : asGuest)(async (yt) => {
      const { header, sections = [] } = await yt.music.getArtist(String(id))
      return {
        title: String(header?.title ?? ""),
        cover: artwork(header?.thumbnail?.contents),
        channelId: header?.subscription_button?.channel_id ?? String(id),
        subscribed: Boolean(header?.subscription_button?.subscribed),
        sections: toSections([...sections]),
      }
    })

  const searchOthers = (query) =>
    asGuest(async (yt) => {
      const find = async (type) =>
        ((await yt.music.search(String(query), { type })).contents ?? [])
          .flatMap((shelf) => shelf.contents ?? [])
          .map(toEntry)
          .filter((e) => e?.kind === type)
      const [albums, artists] = await Promise.all([find("album"), find("artist")])
      return { albums, artists }
    })

  const suggest = (query) =>
    asGuest(async (yt) =>
      [...(await yt.music.getSearchSuggestions(String(query)))]
        .flatMap((section) => [...(section.contents ?? [])])
        .map((item) => String(item.suggestion ?? ""))
        .filter(Boolean)
    )

  return {
    search, resolve, accountName, playlists, playlist, explore, collection,
    rate, addToPlaylist, removeFromPlaylist, createPlaylist, renamePlaylist, deletePlaylist,
    follow, saveAlbum, reportPlay, saved, radio, artist, searchOthers, suggest, release,
  }
}
