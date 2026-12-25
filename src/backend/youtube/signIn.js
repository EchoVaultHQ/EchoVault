import log from "../../logger.js"

const URL_SIGN_IN =
  "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F"
const LANDING = "https://music.youtube.com/"
// Google turns embedded Chromium away from its sign-in page; it accepts Firefox.
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"
const PROOF = ["SAPISID", "__Secure-3PAPISID"]

const ofYouTube = ({ domain }) => /(^|\.)youtube\.com$/.test(domain)

/**
 * Opens Google's own sign-in page in a throwaway session and resolves with the
 * account's youtube.com Cookie header, or null if the user closed the window.
 */
export function signInWithWindow({ BrowserWindow, session, parent, pollMs = 500 }) {
  const ses = session.fromPartition("youtube-signin")
  // Chromium's client hints would contradict the user agent.
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = Object.fromEntries(
      Object.entries(details.requestHeaders).filter(([name]) => !name.toLowerCase().startsWith("sec-ch-ua"))
    )
    callback({ requestHeaders: { ...headers, "User-Agent": USER_AGENT } })
  })
  const win = new BrowserWindow({
    parent,
    width: 1000,
    height: 800,
    autoHideMenuBar: true,
    webPreferences: { session: ses, sandbox: true },
  })
  // A remote page holding a Google sign-in: no extra windows, no permissions.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  ses.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))

  return new Promise((resolve) => {
    let done = false
    const finish = async (cookie) => {
      if (done) return
      done = true
      clearInterval(timer)
      if (!win.isDestroyed()) win.destroy()
      await ses.clearStorageData().catch((err) => log.warn("youtube :: sign-in cleanup failed:", err.message))
      resolve(cookie)
    }
    const timer = setInterval(async () => {
      try {
        if (!win.webContents.getURL().startsWith(LANDING)) return
        const found = (await ses.cookies.get({})).filter((c) => ofYouTube(c) && c.value)
        if (found.some((c) => PROOF.includes(c.name))) finish(found.map((c) => `${c.name}=${c.value}`).join("; "))
      } catch (err) {
        log.warn("youtube :: sign-in cookie read failed:", err.message)
      }
    }, pollMs)
    win.on("closed", () => finish(null))
    win
      .loadURL(URL_SIGN_IN, { userAgent: USER_AGENT })
      .catch((err) => log.warn("youtube :: sign-in page failed to load:", err.message))
  })
}
