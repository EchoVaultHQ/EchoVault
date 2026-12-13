import fs from "node:fs"
import path from "node:path"
import { dialog, ipcMain, shell } from "electron"
import { scanFolder, countAudioFiles } from "./scanner.js"
import { watchFolders } from "./watcher.js"
import { promoteLocationOrDeleteTrack, mergeMetadataDuplicates } from "./trackDedupe.js"
import {
  GET_FOLDERS_WITH_TRACK_COUNT,
  DELETE_FOLDER,
  CLEAN_ORPHAN_TRACKS,
  CLEAN_ORPHAN_TRACK_LOCATIONS,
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
} from "../db/queries.js"

// A scan can be cancelled from the UI. scanFolder has no abort hook, so the
// progress callback throws this: it stops the current folder at its next file
// (scanFolder logs and swallows it) and the loops below stop between folders.
class ScanCanceled extends Error {}
let cancelRequested = false
let scanning = false

export function cancelScan() {
  if (scanning) cancelRequested = true
  return { success: true, scanning }
}

/** Is `child` the same as, or inside, `parent`? Case-insensitive on Windows/macOS. */
function relation(a, b) {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, "")
  const ci = process.platform === "win32" || process.platform === "darwin"
  const x = ci ? norm(a).toLowerCase() : norm(a)
  const y = ci ? norm(b).toLowerCase() : norm(b)
  if (x === y) return "duplicate"
  if (x.startsWith(y + path.sep)) return "inside"
  if (y.startsWith(x + path.sep)) return "contains"
  return null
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
  scanning = true
  cancelRequested = false
  const before = totalTracks(db)
  const unreachable = []
  const targets = []
  for (const f of folders) {
    const health = folderHealth(f)
    if (health === "ok") targets.push(f)
    else unreachable.push({ path: f, health })
  }
  const total = targets.reduce((sum, folder) => sum + countAudioFiles(folder), 0)
  let current = 0
  try {
    for (const folder of targets) {
      if (cancelRequested) break
      await scanFolder(db, folder, ({ filePath }) => {
        if (cancelRequested) throw new ScanCanceled("scan canceled")
        current++
        send("library:scan-progress", {
          phase,
          current,
          total,
          pct: total ? Math.min(100, Math.round((current / total) * 100)) : 0,
          message: path.basename(filePath),
          folderPath: folder,
        })
      })
    }
    mergeMetadataDuplicates(db)
    watchFolders(db)
  } finally {
    const canceled = cancelRequested
    scanning = false
    cancelRequested = false
    send("library:scan-result", {
      phase,
      checked: current,
      total,
      added: Math.max(0, totalTracks(db) - before),
      canceled,
      unreachable,
    })
  }
}

export async function addFolder(mainWindow, db) {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory", "multiSelections"],
  })
  if (result.canceled) return getFolders(db)

  // Exact duplicates add nothing; nested folders are still scanned but reported.
  const existing = db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path)
  const warnings = checkFolderOverlap(existing, result.filePaths)
  const dupes = new Set(warnings.filter((w) => w.kind === "duplicate").map((w) => w.path))
  const toScan = result.filePaths.filter((p) => !dupes.has(p))
  if (warnings.length && !mainWindow.isDestroyed()) mainWindow.webContents.send("library:folder-warnings", warnings)
  if (toScan.length) await runScan(mainWindow, db, toScan, "add")
  return getFolders(db)
}

export function getFolders(db) {
  return db
    .prepare(GET_FOLDERS_WITH_TRACK_COUNT)
    .all()
    .map((f) => ({ ...f, health: folderHealth(f.path) }))
}

/** What removing this folder would take with it, for the confirmation dialog. */
export function getFolderRemovalImpact(db, folderPath) {
  const row = db.prepare(GET_FOLDER_REMOVAL_IMPACT).get(folderPath) || {}
  return { tracks: row.tracks || 0, plays: row.plays || 0, inPlaylists: row.inPlaylists || 0 }
}

export async function rescanFolder(mainWindow, db, folderPath) {
  await runScan(mainWindow, db, [folderPath], "rescan")
  return getFolders(db)
}

export function removeFolder(db, folderPath) {
  // Promote any track whose primary copy lives in this folder to a
  // surviving location elsewhere *before* deleting the folder - DELETE_FOLDER
  // cascades to tracks/track_locations immediately, so this must run first.
  const folder = db.prepare(GET_FOLDER_ID_BY_PATH).get(folderPath)
  if (folder) {
    const paths = db.prepare(GET_TRACK_PATHS_BY_FOLDER).all(folder.id).map((t) => t.file_path)
    for (const p of paths) promoteLocationOrDeleteTrack(db, p)
  }

  db.prepare(DELETE_FOLDER).run(folderPath)
  db.prepare(CLEAN_ORPHAN_TRACKS).run()
  db.prepare(CLEAN_ORPHAN_TRACK_LOCATIONS).run()
  // clean up empty artists
  db.prepare(DELETE_ARTIST_WITHOUT_TRACKS).run()

  watchFolders(db)
  return db.prepare(GET_FOLDERS_WITH_TRACK_COUNT).all()
}

export async function rescanLibrary(mainWindow, db) {
  const folders = db.prepare(GET_FOLDER_PATHS).all().map((f) => f.path)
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
  ipcMain.handle("increment-play-count", (event, trackId) => incrementPlayCount(db, trackId))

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
