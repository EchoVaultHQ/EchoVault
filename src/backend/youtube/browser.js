// Finds a browser to sign in with: the system default when it can be used,
// otherwise any installed one.
import path from "node:path"

// Matched against the program's name. Safari and others give no way to read a sign-in.
const FAMILIES = [
  ["firefox", /firefox|librewolf|waterfox|floorp|^zen/i],
  ["chromium", /chrom(e|ium)|brave|msedge|microsoft[- ]edge|opera|vivaldi|thorium/i],
]
export const familyOf = (program) => {
  const name = String(program ?? "").split(/[\\/]/).pop()
  return FAMILIES.find(([, pattern]) => pattern.test(name))?.[0] ?? null
}

const found = (command) => (command && familyOf(command) ? { family: familyOf(command), command } : null)

const LINUX = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "brave-browser", "microsoft-edge", "firefox"]
const MAC = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium", "Firefox"]
const WINDOWS = ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe", "Mozilla Firefox\\firefox.exe"]

const macBinary = (bundle) => {
  const name = path.posix.basename(bundle, ".app")
  return `${bundle}/Contents/MacOS/${name === "Firefox" ? "firefox" : name}`
}

async function linuxDefault({ run, read, env }) {
  const desktop = (await run("xdg-settings", ["get", "default-web-browser"])).trim()
  const dirs = [env.XDG_DATA_HOME || `${env.HOME}/.local/share`, ...(env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":")]
  for (const dir of dirs) {
    const entry = await read(`${dir}/applications/${desktop}`).catch(() => null)
    if (!entry) continue
    const command = /^Exec=\s*"?([^"\s]+)/m.exec(entry)?.[1]
    // Flatpak and Snap browsers cannot see the temporary profile.
    return command && !/(^|\/)(flatpak|env)$|\/snap\//.test(command) ? command : null
  }
  return null
}

export async function findBrowser({ platform, env, exists, run, read, defaultApp }) {
  let preferred = null
  try {
    if (platform === "linux") preferred = await linuxDefault({ run, read, env })
    else {
      const { path: app } = await defaultApp()
      preferred = platform === "darwin" ? macBinary(app) : app
    }
  } catch {
    // no default set: take whatever is installed
  }
  if (found(preferred)) return found(preferred)

  const installed =
    platform === "darwin"
      ? MAC.map((name) => macBinary(`/Applications/${name}.app`))
      : platform === "win32"
        ? [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean).flatMap((root) => WINDOWS.map((rest) => `${root}\\${rest}`))
        : LINUX.flatMap((name) => String(env.PATH || "").split(":").map((dir) => `${dir}/${name}`))
  return found(installed.find((file) => exists(file)))
}
