// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { familyOf, findBrowser } from "./browser.js"

describe("familyOf", () => {
  it.each([
    ["/usr/bin/brave-browser", "chromium"],
    ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "chromium"],
    ["/Applications/Google Chrome.app", "chromium"],
    ["/usr/bin/firefox", "firefox"],
    ["/usr/bin/librewolf", "firefox"],
    ["/Applications/Safari.app", null],
  ])("%s -> %s", (path, family) => expect(familyOf(path)).toBe(family))
})

const linux = (desktop, exec, present = []) => ({
  platform: "linux",
  run: vi.fn(async () => `${desktop}\n`),
  read: vi.fn(async (file) => {
    if (file.endsWith(`/applications/${desktop}`)) return `[Desktop Entry]\nExec=${exec}\n[Desktop Action x]\nExec=other\n`
    throw new Error("ENOENT")
  }),
  exists: (file) => present.includes(file),
  env: { HOME: "/home/u", PATH: "/usr/bin" },
})

describe("findBrowser", () => {
  it("uses the Linux default browser", async () => {
    const system = linux("brave-browser.desktop", "/usr/bin/brave-browser-stable %U", ["/usr/bin/firefox"])
    expect(await findBrowser(system)).toEqual({ family: "chromium", command: "/usr/bin/brave-browser-stable" })
  })

  it.each([
    ["a sandboxed default", "org.mozilla.firefox.desktop", "/usr/bin/flatpak run --command=firefox org.mozilla.firefox @@u %u @@"],
    ["a snap default", "firefox_firefox.desktop", "env BAMF=x /snap/bin/firefox %u"],
    ["an unsupported default", "org.gnome.Epiphany.desktop", "epiphany %U"],
  ])("falls back to an installed browser for %s", async (_name, desktop, exec) => {
    const system = linux(desktop, exec, ["/usr/bin/chromium"])
    expect(await findBrowser(system)).toEqual({ family: "chromium", command: "/usr/bin/chromium" })
  })

  it("answers null with no usable browser", async () => {
    expect(await findBrowser(linux("x.desktop", "x", []))).toBeNull()
  })

  it("uses the Windows default, and Edge when the default is unsupported", async () => {
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    const system = { platform: "win32", env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" }, exists: (f) => f === edge }
    const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    expect(await findBrowser({ ...system, defaultApp: async () => ({ path: chrome }) })).toEqual({ family: "chromium", command: chrome })
    expect(await findBrowser({ ...system, defaultApp: async () => ({ path: "C:\\x\\iexplore.exe" }) })).toEqual({ family: "chromium", command: edge })
  })

  it("looks inside the macOS app bundle, and past Safari", async () => {
    const firefox = "/Applications/Firefox.app/Contents/MacOS/firefox"
    const system = { platform: "darwin", env: {}, exists: (f) => f === firefox, defaultApp: async () => ({ path: "/Applications/Safari.app" }) }
    expect(await findBrowser(system)).toEqual({ family: "firefox", command: firefox })
    expect(await findBrowser({ ...system, defaultApp: async () => ({ path: "/Applications/Brave Browser.app" }) })).toEqual({
      family: "chromium",
      command: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    })
  })
})
