import { app, BrowserWindow, components, nativeImage, protocol, screen, shell } from "electron"
import path from "node:path"
import fs from "node:fs"
import { Readable } from "node:stream"
import started from "electron-squirrel-startup"
import log from "electron-log/main"
import { buildServerStreamResponse } from "./backend/servers/stream.js"
import { serverService } from "./backend/servers/ipc.js"
import { buildYouTubeStreamResponse } from "./backend/youtube/stream.js"
import { youtubeService } from "./backend/youtube/ipc.js"
import { initDB } from "./backend/db/index.js"
import { registerAllHandlers } from "./backend/main/ipcHandlers.js"
import { cancelEnhanceQueue } from "./backend/main/enhanceQueueHandlers.js"
import { stopEngine } from "./backend/main/engine.js"
import { startDrm } from "./backend/main/drm.js"
import {
  getAppleClient,
  getApplePlayback,
} from "./backend/main/apple.js"
import { buildAppleAudioResponse } from "./backend/main/appleStream.js"
import { buildAppleEncResponse } from "./backend/main/applePlayback.js"
import { watchFolders } from "./backend/main/watcher.js"
import { syncOnLaunch } from "./backend/main/library.js"
import { mergeMetadataDuplicates } from "./backend/main/trackDedupe.js"
import { destroyTray } from "./backend/main/tray.js"
import { closeQuits } from "./backend/main/osIntegration.js"
import {
  audioArgs,
  openPaths,
  registerOpenFileHandlers,
  updateWindowsAssociations,
} from "./backend/main/openFiles.js"
import { buildAudioResponse } from "./backend/utils/audioStream.js"
import { readWindowState, writeWindowState } from "./backend/utils/windowState.js"
import { debounce } from "./backend/utils/debounce.js"
import { parseCoverRequest, getThumbPath } from "./backend/utils/coverThumb.js"

// Packaged builds (esp. AppImage) often run with no attached stdout consumer;
// writing to a closed pipe throws an uncaught EPIPE that crashes the main
// process. Swallow it here instead of letting it kill the app.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (err) => {
    if (err.code !== "EPIPE") throw err
  })
}

// logger init
log.initialize()
log.transports.file.level = "info"
// No console consumer in packaged builds - avoid EPIPE crashes from writing
// to a stdout pipe nothing is reading. File transport still captures logs.
log.transports.console.level = app.isPackaged ? false : "debug"
log.transports.file.format = "[{y}-{m}-{d} {h}:{i}:{s}] [{level}] {text}"
log.transports.file.maxSize = 5 * 1024 * 1024

updateWindowsAssociations()
if (started) app.quit()

let mainWindow
let isQuitting = false

// Single instance: closing the window only hides it to the tray, so the app
// stays resident and a second launch would fight the first over userData
// (DB, Chromium cache). Dev runs skip the lock so `npm run start` can coexist
// with an installed build.
const gotSingleInstanceLock = !app.isPackaged || app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  log.info("main :: Another instance is already running - quitting")
  app.quit()
}

// macOS delivers opened files as events, possibly before the app is ready;
// Windows and Linux put them on the command line.
app.on("open-file", (event, filePath) => {
  event.preventDefault()
  openPaths([filePath])
})
openPaths(audioArgs(process.argv))

app.on("second-instance", (_event, argv, cwd) => {
  openPaths(audioArgs(argv, cwd))
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

// MUST be before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: "echovault",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: false,
    },
  },
  {
    scheme: "echovault-audio",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      bypassCSP: false,
    },
  },
])

function createWindow() {
  const isDev = !app.isPackaged
  const isMac = process.platform === "darwin"

  const stateFile = path.join(app.getPath("userData"), "window-state.json")
  const { maximized, ...savedBounds } = readWindowState(stateFile, screen.getAllDisplays()) || {}

  mainWindow = new BrowserWindow({
    show: false,
    // Matches the app canvas (--surface-0). Without it Chromium shows white for
    // any tile it hasn't painted yet, e.g. a flash during a route transition.
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "assets", "icons", "app-icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      // webSecurity stays true (default)
      devTools: isDev,
    },
    center: savedBounds.x === undefined,
    height: 700,
    width: 1280,
    minWidth: 350,
    minHeight: 634,
    ...savedBounds, // last size and position, over the defaults above
    // macOS keeps the native traffic lights (frame:false hides them);
    // Windows/Linux keep the fully custom frameless title bar.
    ...(isMac
      ? { titleBarStyle: "hidden", trafficLightPosition: { x: 12, y: 10 } }
      : { titleBarStyle: "hidden", frame: false }),
  })

  const win = mainWindow
  const save = () => writeWindowState(stateFile, win)
  const saveSoon = debounce(save, 500)
  for (const event of ["resize", "move", "maximize", "unmaximize"]) win.on(event, saveSoon)
  win.on("close", save)

  mainWindow.on("close", (event) => {
    if (isQuitting) return
    if (closeQuits()) return app.quit()
    event.preventDefault()
    mainWindow.hide()
  })

  // Open target="_blank" / window.open navigations in the OS browser
  // instead of spawning an in-app popup window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const { protocol: urlProtocol } = new URL(url)
      if (urlProtocol === "http:" || urlProtocol === "https:") {
        shell.openExternal(url)
      }
    } catch {
      log.warn(`main :: blocked window.open for invalid URL: ${url}`)
    }
    return { action: "deny" }
  })

  mainWindow.once("ready-to-show", () => {
    // mainWindow.maximize()
    if (maximized) mainWindow.maximize()
    mainWindow.show()
    log.info("main :: Main window shown")

    // force close devTools if somehow opened
    if (!isDev && mainWindow.webContents.isDevToolsOpened()) {
      mainWindow.webContents.closeDevTools()
    }
  })

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    log.info(`main :: Loading dev server: ${MAIN_WINDOW_VITE_DEV_SERVER_URL}`)
  } else {
    const indexPath = path.join(
      __dirname,
      `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`
    )
    mainWindow.loadFile(indexPath)
    log.info(`main :: Loading production file: ${indexPath}`)
  }

  if (!isDev) {
    mainWindow.webContents.on("devtools-opened", () => {
      mainWindow.webContents.closeDevTools()
      log.warn("main :: DevTools opened in production - closing")
    })
  }
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return
  startDrm(components)
  log.info("main :: Registering echovault protocol...")

  const thumbCacheDir = path.join(app.getPath("userData"), "covers", "thumbs")

  protocol.handle("echovault", async (request) => {
    try {
      // ?w=<px> asks for a cached, downscaled copy (see coverThumb.js)
      const { filePath, width } = parseCoverRequest(request.url)

      if (!fs.existsSync(filePath)) {
        log.error(`main :: File not found: ${filePath}`)
        return new Response("Not found", { status: 404 })
      }

      const served = width
        ? await getThumbPath(filePath, width, { fs, nativeImage, cacheDir: thumbCacheDir })
        : filePath
      const data = await fs.promises.readFile(served)
      const ext = path.extname(served).toLowerCase()

      const mimeTypes = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".gif": "image/gif",
        ".webp": "image/webp",
      }

      return new Response(data, {
        status: 200,
        headers: { "Content-Type": mimeTypes[ext] || "image/jpeg" },
      })
    } catch (err) {
      log.error("main :: [echovault] Protocol error:", err)
      return new Response(null, { status: 500 })
    }
  })

  // Streams local audio files straight to <audio> for playback, so the
  // renderer never has to read/decode a whole track into memory up front.
  // Uses a fixed "local" host segment (echovault-audio://local/<encoded>,
  // see toStreamUrl in player.js) rather than an empty authority - protocol
  // .handle builds a real WHATWG URL/Request internally, which can be
  // stricter about empty hosts on "standard" schemes. (The echovault://
  // cover URLs above do use an empty host and work, but a real host
  // segment avoids relying on that.)
  protocol.handle("echovault-audio", async (request) => {
    if (request.url.startsWith("echovault-audio://server/")) {
      return buildServerStreamResponse(request.url, request.headers.get("range"), {
        resolve: (serverId, remoteId) => serverService()?.streamTarget(serverId, remoteId) ?? null,
      })
    }

    if (request.url.startsWith("echovault-audio://youtube/")) {
      return buildYouTubeStreamResponse(request.url, request.headers.get("range"), {
        resolve: (videoId, options) => youtubeService().resolve(videoId, options),
      })
    }

    if (request.url.startsWith("echovault-audio://apple-enc/")) {
      return buildAppleEncResponse(request.url, request.headers.get("range"), {
        playback: getApplePlayback(),
      })
    }

    if (request.url.startsWith("echovault-audio://apple/")) {
      return buildAppleAudioResponse(request.url, request.headers.get("range"), {
        getClient: getAppleClient,
      })
    }

    const prefix = "echovault-audio://local/"
    const encoded = request.url.startsWith(prefix)
      ? request.url.slice(prefix.length)
      : request.url.slice("echovault-audio://".length).replace(/^\/?local\//, "")
    const filePath = decodeURIComponent(encoded)

    const result = await buildAudioResponse(
      filePath,
      request.headers.get("range")
    )

    if (result.error) {
      log.error(
        `main :: [echovault-audio] ${result.status} for ${filePath}: ${result.error.message}`
      )
      return new Response(result.status === 404 ? "Not found" : null, {
        status: result.status,
      })
    }

    return new Response(result.body ? Readable.toWeb(result.body) : null, {
      status: result.status,
      headers: result.headers,
    })
  })

  const db = initDB()
  createWindow()
  registerAllHandlers(mainWindow, db)
  registerOpenFileHandlers(mainWindow, db)
  // Engines used to be downloaded here; the app now ships its own.
  fs.rm(path.join(app.getPath("userData"), "engine"), { recursive: true, force: true }, () => {})
  mergeMetadataDuplicates(db)
  watchFolders(db)
  // Picks up what changed while the app was closed, without holding up the window.
  syncOnLaunch(db)
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    log.info("main :: All windows closed - quitting app")
    app.quit()
  }
})

app.on("activate", () => {
  if (mainWindow) mainWindow.show()
})

app.on("before-quit", () => {
  log.info("main :: App quitting")
  isQuitting = true
  cancelEnhanceQueue()
  // No-op unless the native engine was started; closes its stdin so it exits.
  stopEngine().catch((err) => log.warn("main :: engine stop failed ::", err.message))
  destroyTray()
})
