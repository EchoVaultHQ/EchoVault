import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import { parseAudioFile } from "../utils/audioMeta.js"
import { audioFieldsFromFormat, orderFieldsFromCommon } from "../utils/audioFields.js"
import { runLibraryScan } from "./engineScan.js"
import { artistResolver } from "../db/artists.js"
import { promoteLocationOrDeleteTrack, mergeTrackIntoCanonical, serialized } from "./trackDedupe.js"
import {
  INSERT_FOLDER_IF_NOT_EXISTS,
  GET_FOLDER_ID_BY_PATH,
  GET_FOLDER_PATHS,
  GET_TRACK_BY_PATH,
  GET_TRACK_BY_HASH,
  GET_OTHER_TRACK_BY_HASH,
  UPDATE_TRACK_HASH,
  INSERT_TRACK_LOCATION,
  UPSERT_TRACK,
  UPDATE_TRACK_AUDIO,
  UPDATE_TRACK_ORDER,
  UPDATE_FOLDER_LAST_SCANNED,
  GET_LOCATION_BY_PATH,
  GET_KNOWN_TRACKS,
  GET_UNPROBED_PATHS,
  GET_KNOWN_LOCATIONS,
  ADOPT_TRACK,
  ADOPT_LOCATION,
  SET_TRACK_MTIME,
  SET_LOCATION_SEEN,
  DELETE_EMPTY_FOLDER,
} from "../db/queries.js"
import log from "../../logger.js"
import { importExtensions } from "../utils/audioFormats.js"

/**
 * Extracts metadata and writes cover image if embedded.
 */
export async function extractMetadata(filePath, coverName = path.basename(filePath)) {
  try {
    // log.info("extractMetadata :: Start")
    const metadata = await parseAudioFile(filePath)
    // log.info("extractMetadata :: metadata parsed")
    const { common, format } = metadata

    let coverPath = null
    if (common.picture && common.picture[0]) {
      const img = common.picture[0]
      const coverDir = path.join(app.getPath("userData"), "covers")
      if (!fs.existsSync(coverDir)) fs.mkdirSync(coverDir)
      coverPath = path.join(coverDir, `${coverName}.jpg`)
      fs.writeFileSync(coverPath, img.data)
    }
    // log.info("extractMetadata :: coverPath :: End", coverPath)

    return {
      title: common.title || path.basename(filePath),
      artist: common.artist || "Unknown",
      album: common.album || "Unknown",
      duration: format.duration || 0,
      cover: coverPath,
      audio: audioFieldsFromFormat(format),
      order: orderFieldsFromCommon(common),
    }
  } catch (err) {
    log.warn("extractMetadata :: failed to parse", filePath, "::", err.message)
    return null
  }
}

const coversDir = () => path.join(app.getPath("userData"), "covers")

const isUnder = (file, dir) => file === dir || file.startsWith(dir.replace(/[\\/]+$/, "") + path.sep)

/** Database writes are applied this many files at a time, then the app gets a turn. */
const BATCH = 100

/** For files the engine hashed but could not read tags from (DSD, WavPack, ...). */
async function parseTags(filePath, hash) {
  try {
    const { common, format } = await parseAudioFile(filePath, { duration: true })
    let cover = null
    if (common.picture?.[0]) {
      fs.mkdirSync(coversDir(), { recursive: true })
      cover = path.join(coversDir(), `${hash}.jpg`)
      fs.writeFileSync(cover, common.picture[0].data)
    }
    return {
      title: common.title,
      artist: common.artist,
      album: common.album,
      duration: format.duration || 0,
      cover,
      ...audioFieldsFromFormat(format),
    }
  } catch (err) {
    log.warn("syncRoots :: Metadata read failed for:", filePath, "::", err.message)
    return null
  }
}

async function probeFile(filePath) {
  try {
    const { common, format } = await parseAudioFile(filePath)
    return { audio: audioFieldsFromFormat(format), order: orderFieldsFromCommon(common) }
  } catch (err) {
    log.warn("syncRoots :: probe failed for:", filePath, "::", err.message)
    return { audio: audioFieldsFromFormat({}), order: orderFieldsFromCommon({}) }
  }
}

const writeOrder = (statement, order, filePath) =>
  order && statement.run(order.trackNo, order.discNo, order.albumArtist, order.genre, order.year, filePath)

/** What to record for one file the engine reported. Synchronous: it runs inside a transaction. */
function fileWriter(db, loose) {
  const q = (sql) => db.prepare(sql)
  const getFolder = q(GET_FOLDER_ID_BY_PATH)
  const insertFolder = q(INSERT_FOLDER_IF_NOT_EXISTS)
  const resolveArtist = artistResolver(db)
  const getTrackByPath = q(GET_TRACK_BY_PATH)
  const getTrackByHash = q(GET_TRACK_BY_HASH)
  const getOtherTrackByHash = q(GET_OTHER_TRACK_BY_HASH)
  const updateTrackHash = q(UPDATE_TRACK_HASH)
  const insertLocation = q(INSERT_TRACK_LOCATION)
  const upsertTrack = q(UPSERT_TRACK)
  const updateAudio = q(UPDATE_TRACK_AUDIO)
  const updateOrder = q(UPDATE_TRACK_ORDER)
  const getLocation = q(GET_LOCATION_BY_PATH)
  const setTrackMtime = q(SET_TRACK_MTIME)
  const setLocationSeen = q(SET_LOCATION_SEEN)

  const writeAudio = (tags, filePath) =>
    updateAudio.run(tags?.bitDepth ?? 0, tags?.sampleRate ?? 0, tags?.bitrate ?? 0, filePath)

  const adoptTrack = q(ADOPT_TRACK)
  const adoptLocation = q(ADOPT_LOCATION)

  // A loose file (opened from the OS) must not turn its directory into a library folder.
  function folderId(dir) {
    if (!loose) insertFolder.run(dir)
    return getFolder.get(dir)?.id ?? null
  }

  function upsert({ path: filePath, dir, size, mtimeMs, hash, tags, order }) {
    const folder = folderId(dir)
    const artistName = tags.artist || "Unknown Artist"
    const artistId = resolveArtist(artistName, tags.cover)
    upsertTrack.run(
      folder,
      artistId,
      filePath,
      tags.title || path.basename(filePath),
      tags.album || "",
      artistName,
      tags.duration || 0,
      tags.cover || null,
      size,
      hash
    )
    writeAudio(tags, filePath)
    writeOrder(updateOrder, order, filePath)
    setTrackMtime.run(mtimeMs, filePath)
  }

  return function write(file) {
    const { path: filePath, dir, size, mtimeMs, unchanged, hash, tags } = file

    // Opened before its folder was added: it belongs to the folder now.
    if (!loose && (getTrackByPath.get(filePath)?.folder_id === null || getLocation.get(filePath)?.folder_id === null)) {
      const folder = folderId(dir)
      adoptTrack.run(folder, filePath)
      adoptLocation.run(folder, filePath)
    }

    // A secondary copy of another track (e.g. merged by mergeMetadataDuplicates)
    // must not come back as a track of its own.
    if (getLocation.get(filePath)) {
      setLocationSeen.run(size, mtimeMs, filePath)
      return
    }

    const existing = getTrackByPath.get(filePath)
    if (unchanged) {
      if (existing && existing.file_mtime == null) setTrackMtime.run(mtimeMs, filePath)
      return
    }

    if (existing) {
      const other = getOtherTrackByHash.get(hash, existing.id)
      if (other) {
        // Same content as a different track: merge into the earlier row.
        const [canonical, duplicate] = existing.id < other.id ? [existing, other] : [other, existing]
        mergeTrackIntoCanonical(db, canonical, duplicate)
        return
      }
      const sameContent = existing.content_hash ? existing.content_hash === hash : existing.file_size === size
      if (sameContent) {
        if (!existing.content_hash) updateTrackHash.run(hash, filePath)
        // Zeros when the file can't say, so it is not asked again on every scan.
        if (existing.sampleRate == null) writeAudio(tags, filePath)
        writeOrder(updateOrder, file.order, filePath)
        setTrackMtime.run(mtimeMs, filePath)
        return
      }
      if (tags) upsert(file)
      return
    }

    const twin = getTrackByHash.get(hash)
    if (twin) {
      // Same song under another path: a location, not a duplicate track.
      insertLocation.run(twin.id, folderId(dir), filePath, size)
      setLocationSeen.run(size, mtimeMs, filePath)
      return
    }
    if (tags) upsert(file)
  }
}

/** Every path the database has under `roots`, as the engine wants it. */
function knownFiles(db, roots) {
  const under = (row) => roots.some((root) => isUnder(row.file_path, root))
  const tracks = db.prepare(GET_KNOWN_TRACKS).all().filter(under)
  const locations = db.prepare(GET_KNOWN_LOCATIONS).all().filter(under)
  return [
    ...tracks.map((t) => ({
      path: t.file_path,
      size: t.content_hash ? t.file_size : null, // no hash yet: have it read
      mtimeMs: t.file_mtime,
    })),
    ...locations.map((l) => ({ path: l.file_path, size: l.file_size, mtimeMs: l.file_mtime })),
  ]
}

/**
 * Run the engine over `roots` (folders or single files) and record what it
 * reports. Adds and updates only. Returns what was seen.
 */
async function importFiles(db, roots, known, { onTotal, onFile, signal, loose } = {}) {
  // Rows from before audio facts, album positions or genre and year were stored: read their headers, no rehash.
  const unprobed = new Set(db.prepare(GET_UNPROBED_PATHS).all().map((t) => t.file_path))
  const updateAudio = db.prepare(UPDATE_TRACK_AUDIO)
  const updateOrder = db.prepare(UPDATE_TRACK_ORDER)
  const write = fileWriter(db, loose)
  const insertFolder = db.prepare(INSERT_FOLDER_IF_NOT_EXISTS)
  const seenFiles = new Set()
  const seenDirs = new Set()
  const unreadable = []
  let batch = []

  // One write at a time across the app, so the scan and the watcher can't both
  // decide the same content is new (see serialized()).
  async function flush() {
    if (!batch.length) return
    const files = batch
    batch = []
    await serialized(async () => {
      if (signal?.aborted) return
      db.transaction(() => files.forEach(write))()
    })
    await new Promise((resolve) => setImmediate(resolve))
  }

  await runLibraryScan(
    { roots, extensions: importExtensions(), coverDir: coversDir(), known },
    {
      signal,
      async onMessage(message) {
        if (message.type === "total") onTotal?.(message.total)
        else if (message.type === "dir") {
          seenDirs.add(message.path)
          if (!loose) insertFolder.run(message.path)
        } else if (message.type === "error") {
          log.warn("syncRoots :: could not read:", message.path, "::", message.message)
          unreadable.push(message.path)
        } else if (message.type === "file") {
          seenFiles.add(message.path)
          onFile?.({ filePath: message.path })
          if (message.unchanged && unprobed.has(message.path)) {
            // Zeros when the file can't say, so it is not asked again.
            const { audio, order } = await probeFile(message.path)
            updateAudio.run(audio.bitDepth, audio.sampleRate, audio.bitrate, message.path)
            writeOrder(updateOrder, order, message.path)
          }
          if (!message.unchanged) message.order = (await probeFile(message.path)).order
          if (!message.unchanged && !message.tags) message.tags = await parseTags(message.path, message.hash)
          batch.push(message)
          if (batch.length >= BATCH) await flush()
        }
      },
    }
  )
  await flush()

  return { seenFiles, seenDirs, unreadable }
}

/** Record single files that just appeared, as one engine scan. */
export async function syncFiles(db, files, options) {
  await importFiles(db, files, knownFiles(db, files), options)
}

/**
 * Bring the database in line with the folders under `roots`, at any depth.
 * The engine walks, hashes and reads tags; this only writes. Nothing is removed
 * unless the whole scan succeeds.
 */
export async function syncRoots(db, roots, options = {}) {
  const { signal } = options
  log.info("syncRoots :: Start ::", roots)
  for (const root of roots) db.prepare(INSERT_FOLDER_IF_NOT_EXISTS).run(root)

  const known = knownFiles(db, roots)
  const { seenFiles, seenDirs, unreadable } = await importFiles(db, roots, known, options)
  if (signal?.aborted) return

  // A root that comes up empty is far more likely an unmounted drive than a
  // library deleted by hand: keep it. Removing the folder still removes it.
  const found = [...seenFiles]
  const empty = roots.filter((root) => !found.some((file) => isUnder(file, root)))
  if (empty.length) log.warn("syncRoots :: no files found, nothing removed under:", empty)
  const protectedPath = (p) => [...unreadable, ...empty].some((dir) => isUnder(p, dir)) || fs.existsSync(p)
  const missing = known.map((k) => k.path).filter((p) => !seenFiles.has(p) && !protectedPath(p))
  await serialized(async () => {
    db.transaction(() => {
      for (const file of missing) promoteLocationOrDeleteTrack(db, file)
      for (const { path: folder } of db.prepare(GET_FOLDER_PATHS).all()) {
        if (!roots.some((root) => isUnder(folder, root))) continue
        if (!roots.includes(folder) && !seenDirs.has(folder) && !protectedPath(folder)) {
          db.prepare(DELETE_EMPTY_FOLDER).run(folder)
        } else {
          db.prepare(UPDATE_FOLDER_LAST_SCANNED).run(db.prepare(GET_FOLDER_ID_BY_PATH).get(folder).id)
        }
      }
    })()
  })
  log.info("syncRoots :: End :: removed", missing.length)
}

/** One folder, for callers that don't care why it failed. */
export async function scanFolder(db, folderPath, onFile) {
  try {
    await syncRoots(db, [folderPath], { onFile })
  } catch (err) {
    log.error(`scanFolder :: Failed to scan folder ${folderPath}:`, err.message)
  }
}
