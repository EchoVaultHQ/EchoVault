import { createLibraryWriter } from "../servers/library.js"
import { serverService } from "../servers/ipc.js"
import fs from "node:fs"
import path from "node:path"
import { dialog, ipcMain, shell } from "electron"
import { syncRoots } from "./scanner.js"
import { markDuplicates } from "../servers/duplicates.js"
import { relation, rootFolders, rootOf } from "../utils/folders.js"
import log from "../../logger.js"
import { watchFolders } from "./watcher.js"
import { promoteLocationOrDeleteTrack, mergeMetadataDuplicates } from "./trackDedupe.js"
import {
  GET_FOLDERS_WITH_TRACK_COUNT,
  DELETE_FOLDER,
  CLEAN_ORPHAN_TRACKS,
  CLEAN_ORPHAN_TRACK_LOCATIONS,
  GET_TRACK_BY_PATH,
  GET_FOLDER_PATHS,
  GET_FOLDER_ID_BY_PATH,
  GET_TRACK_PATHS_BY_FOLDER,
  DELETE_ARTIST_WITHOUT_TRACKS,
  INCREMENT_PLAY_COUNT,
  GET_TOP_PLAYED_TRACKS,
  GET_TOP_PLAYED_ARTISTS,
  GET_TOTAL_PLAYS,
  GET_RECENTLY_PLAYED,
  GET_LAST_SCANNED_AT,
  GET_ARTIST_BY_NAME,
  GET_FOLDER_REMOVAL_IMPACT,
  GET_TOTAL_TRACK_COUNT,
  DELETE_TRACK_LOCATIONS_BY_FOLDER,
} from "../db/queries.js"

// A scan can be cancelled from the UI: aborting kills the scanning engine.
let running = null

// The silent catch-up scan at launch.
let launchSync = null

export async function syncOnLaunch(db) {
  const roots = rootFolders(db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path)).filter((p) => folderHealth(p) === "ok")
  if (!roots.length) return
  const abort = new AbortController()
  launchSync = abort
  try {
    await syncRoots(db, roots, { signal: abort.signal })
    mergeMetadataDuplicates(db)
    markDuplicates(db)
  } catch (err) {
    if (!abort.signal.aborted) log.error("syncOnLaunch :: failed ::", err.message)
  } finally {
    if (launchSync === abort) launchSync = null
  }
}

function stopLaunchSync() {
  if (!launchSync) return false
  launchSync.abort()
  launchSync = null
  return true
}

export function cancelScan() {
  const scanning = running !== null
  running?.abort()
  return { success: true, scanning }
}

/** Every stored folder row at or under `folderPath`: the scan keeps one per subfolder. */
function familyOf(db, folderPath) {
  const below = db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path).filter((p) => relation(p, folderPath) === "inside")
  return [folderPath, ...below]
}

/** Warnings for folders being added: exact duplicates, or nested inside / around an existing one. */
export function checkFolderOverlap(existing, candidates) {
  const warnings = []
  for (const c of candidates) {
    for (const e of existing) {
      const kind = relation(c, e)
      if (kind) {
        warnings.push({ path: c, kind, other: e })
        break
      }
    }
  }
  return warnings
}

export function folderHealth(p) {
  try {
    fs.accessSync(p, fs.constants.R_OK)
    return "ok"
  } catch (err) {
    return err.code === "ENOENT" ? "missing" : "unreadable"
  }
}

const totalTracks = (db) => db.prepare(GET_TOTAL_TRACK_COUNT).get()?.total ?? 0

async function runScan(mainWindow, db, folders, phase) {
  const send = (channel, payload) => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
  }
  const interrupted = stopLaunchSync()
  const abort = new AbortController()
  running = abort
  const before = totalTracks(db)
  const unreachable = []
  const targets = []
  for (const f of folders) {
    const health = folderHealth(f)
    if (health === "ok") targets.push(f)
    else unreachable.push({ path: f, health })
  }
  let total = 0
  let current = 0
  try {
    if (targets.length) {
      await syncRoots(db, targets, {
        signal: abort.signal,
        onTotal: (n) => (total = n),
        onFile: ({ filePath }) => {
          current++
          send("library:scan-progress", {
            phase,
            current,
            total,
            pct: total ? Math.min(100, Math.round((current / total) * 100)) : 0,
            message: path.basename(filePath),
            folderPath: targets.find((f) => filePath.startsWith(f)),
          })
        },
      })
    }
  } catch (err) {
    if (!abort.signal.aborted) throw err
  } finally {
    const canceled = abort.signal.aborted
    running = null
    mergeMetadataDuplicates(db)
    markDuplicates(db)
    watchFolders(db)
    send("library:scan-result", {
      phase,
      checked: current,
      total,
      added: Math.max(0, totalTracks(db) - before),
      canceled,
      unreachable,
    })
    if (interrupted) syncOnLaunch(db)
  }
}

export async function addFolder(mainWindow, db) {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory", "multiSelections"],
  })
  if (result.canceled) return getFolders(db)

  await addPaths(mainWindow, db, result.filePaths)
  return getFolders(db)
}

async function addPaths(mainWindow, db, folderPaths) {
  // Exact duplicates add nothing; nested folders are still scanned but reported.
  const existing = db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path)
  const warnings = checkFolderOverlap(existing, folderPaths)
  const dupes = new Set(warnings.filter((w) => w.kind === "duplicate").map((w) => w.path))
  const toScan = folderPaths.filter((p) => !dupes.has(p))
  if (warnings.length && !mainWindow.isDestroyed()) mainWindow.webContents.send("library:folder-warnings", warnings)
  if (toScan.length) await runScan(mainWindow, db, toScan, "add")
}

/** Dropped onto the window: folders join the library, known songs are handed back to play. */
export async function dropPaths(mainWindow, db, paths) {
  const folders = []
  const files = []
  for (const p of paths) {
    try {
      ;(fs.statSync(p).isDirectory() ? folders : files).push(p)
    } catch {
      log.warn("library :: dropped path is not readable:", p)
    }
  }
  if (folders.length) await addPaths(mainWindow, db, folders)
  const getTrack = db.prepare(GET_TRACK_BY_PATH)
  const tracks = files.map((file) => getTrack.get(file)).filter(Boolean)
  return { tracks, unknown: files.length - tracks.length }
}

const ROLLED_UP = ["trackCount", "totalSize", "losslessCount", "lossyCount", "alacCount", "loudnessScanned"]

/** The folders the user added, each with the counts of its whole tree. */
export function getFolders(db) {
  const rows = db.prepare(GET_FOLDERS_WITH_TRACK_COUNT).all()
  const roots = rootOf(rows.map((f) => f.path))
  const totals = new Map(rows.filter((f) => roots.get(f.path) === f.path).map((f) => [f.path, { ...f }]))
  for (const row of rows) {
    const total = totals.get(roots.get(row.path))
    if (row.path === total.path) continue
    for (const key of ROLLED_UP) if (key in row) total[key] = (total[key] || 0) + row[key]
  }
  return [...totals.values()].map((total) => ({ ...total, health: folderHealth(total.path) }))
}

/** What removing this folder would take with it, for the confirmation dialog. */
export function getFolderRemovalImpact(db, folderPath) {
  const impact = { tracks: 0, plays: 0, inPlaylists: 0 }
  const query = db.prepare(GET_FOLDER_REMOVAL_IMPACT)
  for (const folder of familyOf(db, folderPath)) {
    const row = query.get(folder) || {}
    for (const key of Object.keys(impact)) impact[key] += row[key] || 0
  }
  return impact
}

export async function rescanFolder(mainWindow, db, folderPath) {
  await runScan(mainWindow, db, [folderPath], "rescan")
  return getFolders(db)
}

export function removeFolder(db, folderPath) {
  // A scan still running would write the folder straight back.
  const interrupted = stopLaunchSync()
  running?.abort()
  const family = familyOf(db, folderPath)
  const ids = family.map((p) => db.prepare(GET_FOLDER_ID_BY_PATH).get(p)?.id).filter(Boolean)
  // Copies inside the tree go first, so no track is "promoted" to a file that is
  // being removed too. Then promote tracks that survive elsewhere *before*
  // removing the folders - that cascades to tracks/track_locations.
  for (const id of ids) db.prepare(DELETE_TRACK_LOCATIONS_BY_FOLDER).run(id)
  for (const id of ids) {
    for (const { file_path } of db.prepare(GET_TRACK_PATHS_BY_FOLDER).all(id)) promoteLocationOrDeleteTrack(db, file_path)
  }
  for (const p of family) db.prepare(DELETE_FOLDER).run(p)

  db.prepare(CLEAN_ORPHAN_TRACKS).run()
  db.prepare(CLEAN_ORPHAN_TRACK_LOCATIONS).run()
  // clean up empty artists
  db.prepare(DELETE_ARTIST_WITHOUT_TRACKS).run()
  markDuplicates(db)

  watchFolders(db)
  if (interrupted) syncOnLaunch(db) // the other folders still need it
  return getFolders(db)
}

export async function rescanLibrary(mainWindow, db) {
  const folders = rootFolders(db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path))
  await runScan(mainWindow, db, folders, "rescan")
  return getFolders(db)
}

export function getLastScanned(db) {
  return db.prepare(GET_LAST_SCANNED_AT).get()?.lastScannedAt || null
}

export function incrementPlayCount(db, trackId) {
  try {
    const stmt = db.prepare(INCREMENT_PLAY_COUNT)
    stmt.run(trackId)
    return { success: true }
  } catch (error) {
    console.error("Error incrementing play count:", error)
    throw error
  }
}

export async function getTopPlayedTracks(db) {
  try {
    const stmt = db.prepare(GET_TOP_PLAYED_TRACKS)
    const tracks = stmt.all()

    // Add cover data URLs using custom protocol
    const withCovers = await Promise.all(
      tracks.map(async (track) => {
        if (track.cover) {
          const url = track.cover.startsWith("/")
            ? `echovault://${track.cover}`
            : `echovault:///${track.cover}`
          return {
            ...track,
            coverDataUrl: url,
          }
        } else {
          return { ...track, coverDataUrl: null }
        }
      })
    )

    return withCovers
  } catch (error) {
    console.error("Error getting top played tracks:", error)
    return []
  }
}

export async function getRecentlyPlayed(db) {
  try {
    const stmt = db.prepare(GET_RECENTLY_PLAYED)
    const tracks = stmt.all()

    const withCovers = await Promise.all(
      tracks.map(async (track) => {
        if (track.cover) {
          const url = track.cover.startsWith("/")
            ? `echovault://${track.cover}`
            : `echovault:///${track.cover}`
          return { ...track, coverDataUrl: url }
        }
        return { ...track, coverDataUrl: null }
      })
    )

    return withCovers
  } catch (error) {
    console.error("Error getting recently played tracks:", error)
    return []
  }
}

export function getTopPlayedArtists(db) {
  try {
    const stmt = db.prepare(GET_TOP_PLAYED_ARTISTS)
    return stmt.all()
  } catch (error) {
    console.error("Error getting top played artists:", error)
    return []
  }
}

export function getTotalPlays(db) {
  try {
    const stmt = db.prepare(GET_TOTAL_PLAYS)
    const result = stmt.get()
    return { totalPlays: result.totalPlays || 0 }
  } catch (error) {
    console.error("Error getting total plays:", error)
    return { totalPlays: 0 }
  }
}

export function getArtistByName(db, name) {
  try {
    const stmt = db.prepare(GET_ARTIST_BY_NAME)
    const artist = stmt.get(name)
    return artist || null
  } catch (error) {
    console.error("Error getting artist by name:", error)
    return null
  }
}

export function registerLibraryHandlers(mainWindow, db) {
  // add folder
  ipcMain.handle("library:add-folder", () => addFolder(mainWindow, db))
  ipcMain.handle("library:drop-paths", (e, paths) => dropPaths(mainWindow, db, paths))

  // folders
  ipcMain.handle("library:get-folders", () => getFolders(db))

  // remove folder
  ipcMain.handle("library:remove-folder", (e, folderPath) => removeFolder(db, folderPath))

  // rescan
  ipcMain.handle("library:rescan-library", () => rescanLibrary(mainWindow, db))
  ipcMain.handle("library:rescan-folder", (e, folderPath) => rescanFolder(mainWindow, db, folderPath))
  ipcMain.handle("library:cancel-scan", () => cancelScan())
  ipcMain.handle("library:folder-impact", (e, folderPath) => getFolderRemovalImpact(db, folderPath))
  ipcMain.handle("library:reveal-folder", async (e, folderPath) => {
    if (typeof folderPath !== "string" || !folderPath) return { success: false }
    const err = await shell.openPath(folderPath)
    return { success: !err, error: err || null }
  })

  // last scanned (global, across all folders)
  ipcMain.handle("library:get-last-scanned", () => getLastScanned(db))

  // Increment play count when a track is played
  const writer = createLibraryWriter(db, (id) => serverService()?.accountFor(id) ?? null)
  ipcMain.handle("increment-play-count", (event, trackId) => {
    void writer.scrobble(trackId)
    return incrementPlayCount(db, trackId)
  })

  // Get top 10 most played tracks
  ipcMain.handle("get-top-played-tracks", () => getTopPlayedTracks(db))

  // Get most recently played tracks (for Library "Recently Played" panel)
  ipcMain.handle("get-recently-played", () => getRecentlyPlayed(db))

  // Get top 10 most played artists
  ipcMain.handle("get-top-played-artists", () => getTopPlayedArtists(db))

  // Get total plays count
  ipcMain.handle("get-total-plays", () => getTotalPlays(db))

  // Get artist by name (for cover data)
  ipcMain.handle("get-artist-by-name", (event, name) => getArtistByName(db, name))
}
