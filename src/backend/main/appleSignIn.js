import path from "node:path"
import log from "../../logger.js"

const URL_SIGN_IN = "https://music.apple.com/login"

// A signed-out page already sets the cookie, empty, so only a value counts.
const isToken = (c) => c.value && /(^|\.)apple\.com$/.test(c.domain)

/**
 * Opens Apple's own sign-in page in a throwaway session and resolves with the
 * account's media-user-token, or null if the user closed the window.
 */
export function signInWithWindow({ BrowserWindow, session, parent, platform = process.platform, pollMs = 500 }) {
  const ses = session.fromPartition("apple-signin")
  const win = new BrowserWindow({
    parent,
    width: 1000,
    height: 800,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      sandbox: true,
      // Windows handles passkeys in its own dialog. Apple's form is in a frame,
      // so the preload has to run in subframes too.
      ...(platform !== "win32" && {
        preload: path.join(__dirname, "appleSignInPreload.cjs"),
        nodeIntegrationInSubFrames: true,
      }),
    },
  })

  return new Promise((resolve) => {
    let done = false
    const finish = async (token) => {
      if (done) return
      done = true
      clearInterval(timer)
      if (!win.isDestroyed()) win.destroy()
      await ses.clearStorageData().catch((err) => log.warn("apple :: sign-in cleanup failed:", err.message))
      resolve(token)
    }
    const timer = setInterval(async () => {
      try {
        const found = (await ses.cookies.get({ name: "media-user-token" })).find(isToken)
        if (found) finish(found.value)
      } catch (err) {
        log.warn("apple :: sign-in cookie read failed:", err.message)
      }
    }, pollMs)
    win.on("closed", () => finish(null))
    win.loadURL(URL_SIGN_IN).catch((err) => log.warn("apple :: sign-in page failed to load:", err.message))
  })
}
