import { spawn } from "node:child_process"
import log from "../../logger.js"

export const CLI_PACKAGE = "EchoVault-CLI"
export const CLI_COMMAND = "echovault"
export const MANUAL_INSTALL = `pip install ${CLI_PACKAGE}`

// pipx first: it puts `echovault` on PATH by itself. Plain pip is the fallback.
// Fixed argv, never a shell: nothing from the renderer reaches a command line.
function candidates(platform = process.platform) {
  const pip = (cmd, pre = []) => ({ kind: "pip", cmd, probe: [...pre, "-m", "pip", "--version"], pre })
  return [
    { kind: "pipx", cmd: "pipx", probe: ["--version"], pre: [] },
    ...(platform === "win32" ? [pip("py", ["-3"])] : []),
    pip("python3"),
    pip("python"),
  ]
}

/** Run a command to the end. Resolves { code, out }; code is null when it could not start. */
export function run(cmd, args, { onLine, spawnFn = spawn, timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve) => {
    let out = ""
    let child
    try {
      child = spawnFn(cmd, args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    } catch {
      return resolve({ code: null, out })
    }
    const timer = setTimeout(() => child.kill(), timeoutMs)
    let carry = ""
    const feed = (chunk) => {
      const text = chunk.toString()
      out += text
      carry += text
      const lines = carry.split(/\r?\n/)
      carry = lines.pop()
      for (const l of lines) if (l.trim()) onLine?.(l.trim())
    }
    child.stdout?.on("data", feed)
    child.stderr?.on("data", feed)
    child.on("error", () => {
      clearTimeout(timer)
      resolve({ code: null, out })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (carry.trim()) onLine?.(carry.trim())
      resolve({ code, out })
    })
  })
}

/** The first installer on this machine that answers, or null when there is no Python. */
export async function findInstaller(opts = {}) {
  for (const c of candidates(opts.platform)) {
    const { code } = await run(c.cmd, c.probe, { ...opts, onLine: undefined, timeoutMs: 15000 })
    if (code === 0) return c
  }
  return null
}

const versionOf = (text, re) => re.exec(text)?.[1] ?? null

/** { installer: "pipx"|"pip"|null, installed, version } */
export async function cliStatus(opts = {}) {
  const installer = await findInstaller(opts)
  if (!installer) return { installer: null, installed: false, version: null }
  const quiet = { ...opts, onLine: undefined, timeoutMs: 20000 }
  if (installer.kind === "pipx") {
    const { out } = await run(installer.cmd, ["list", "--short"], quiet)
    const version = versionOf(out, new RegExp(`^${CLI_PACKAGE}\\s+(\\S+)`, "im"))
    if (version) return { installer: "pipx", installed: true, version }
  }
  // An install made with plain pip earlier is still an install.
  const pip = installer.kind === "pip" ? installer : candidates(opts.platform).find((c) => c.kind === "pip")
  const { code, out } = await run(pip.cmd, [...pip.pre, "-m", "pip", "show", CLI_PACKAGE], quiet)
  const version = code === 0 ? versionOf(out, /^Version:\s*(\S+)/im) : null
  return { installer: installer.kind, installed: Boolean(version), version }
}

/** Install or update. Resolves { ok } or { ok: false, code, message }. */
export async function installCli(onLine = () => {}, opts = {}) {
  const installer = await findInstaller(opts)
  if (!installer) return { ok: false, code: "no_python", message: "Python 3 was not found" }
  const args =
    installer.kind === "pipx"
      ? ["install", "--force", CLI_PACKAGE]
      : [...installer.pre, "-m", "pip", "install", "--user", "--upgrade", CLI_PACKAGE]
  log.info(`cli :: installing with ${installer.kind}`)
  const { code, out } = await run(installer.cmd, args, { ...opts, onLine })
  if (code === 0) return { ok: true, installer: installer.kind }
  const last = out.trim().split(/\r?\n/).filter(Boolean).pop() ?? ""
  log.error(`cli :: install failed (${code}) :: ${last}`)
  return { ok: false, code: "failed", message: last || `installer exited with ${code}` }
}
