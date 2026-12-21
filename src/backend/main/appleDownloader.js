import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { execFile, spawn } from "node:child_process"
import { app } from "electron"
import log from "../../logger.js"

const MAX_FILE_BYTES = 64 * 1024 * 1024
const CONCURRENCY = 4

export function readFairPlayManifest() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "apple-fairplay-manifest.json") : null,
    path.join(__dirname, "apple-fairplay-manifest.json"),
    path.join(app.getAppPath(), "apple-fairplay-manifest.json"),
  ].filter(Boolean)
  for (const p of candidates) {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf-8"))
  }
  throw new Error("apple-fairplay-manifest.json not found in any known location")
}

function execFileText(cmd, args, timeout = 5000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr
        return reject(err)
      }
      resolve(stdout)
    })
  })
}

// wsl.exe outputs UTF-16LE on Windows; strip NUL bytes safely.
function cleanWslOutput(text) {
  return String(text || "").replace(/\0/g, "").trim()
}

export async function detectWsl2(execImpl = execFileText) {
  try {
    const raw = await execImpl("wsl.exe", ["-l", "-q"])
    const distros = cleanWslOutput(raw)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && !/^docker-desktop/i.test(s))
    if (distros.length === 0) return { available: false, reason: "no-distro", distros: [] }
    const distro = distros[0]
    const archRaw = await execImpl("wsl.exe", ["-d", distro, "--", "uname", "-m"])
    const arch = cleanWslOutput(archRaw)
    if (arch !== "x86_64") {
      return { available: false, reason: "arch", distros, arch }
    }
    return { available: true, distro, distros, arch }
  } catch {
    return { available: false, reason: "wsl2-missing", distros: [] }
  }
}

/**
 * Determine whether Apple Music FairPlay login + streaming is supported.
 * Targets: Linux x86_64 (native) and Windows x86_64 (WSL2). macOS is intentionally excluded.
 */
export async function appleSupport({
  platform = process.platform,
  arch = process.arch,
  wslCheck = detectWsl2,
} = {}) {
  if (arch !== "x64") {
    return { supported: false, reason: "arch", mode: null }
  }
  if (platform === "linux") {
    return { supported: true, mode: "linux-native" }
  }
  if (platform === "win32") {
    const wsl = await wslCheck()
    if (wsl.available) {
      return { supported: true, mode: "win-wsl2", distro: wsl.distro }
    }
    return { supported: false, reason: wsl.reason || "wsl2-missing", mode: null }
  }
  return { supported: false, reason: "platform", mode: null }
}

export function getAppleResourceDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "apple") : null,
    path.join(app.getAppPath(), "resources", "apple"),
  ].filter(Boolean)
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

function toWslPathLocal(winPath) {
  const m = String(winPath || "").match(/^([A-Za-z]):[\\/](.*)$/)
  if (!m) return String(winPath || "").replace(/\\/g, "/")
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`
}

// Must match the Rust helper's lookup ($XDG_CONFIG_HOME/echovault/apple/fairplay, lowercase),
// not Electron's userData (~/.config/EchoVault) — Linux paths are case-sensitive.
export function getAppleFairPlayDirs({ configHome = app.getPath("appData") } = {}) {
  const root = path.join(configHome, "echovault", "apple", "fairplay")
  return {
    root,
    lib64Dir: path.join(root, "rootfs", "system", "lib64"),
    filesDir: path.join(root, "files"),
  }
}

export function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256")
    const stream = fs.createReadStream(filePath)
    stream.on("error", reject)
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("end", () => resolve(hash.digest("hex")))
  })
}

/**
 * Run a POSIX shell script inside WSL2 by piping it to `sh -s` over stdin.
 * Avoids Win32 CreateProcess / wsl.exe quoting and length mangling of `$HOME`, `;`, `||`.
 */
function runWslScript(distro, script, { timeout = 30000, signal, onStdoutLine } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("wsl.exe", ["-d", distro, "--", "sh", "-s"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    })
    let stdout = ""
    let stderr = ""
    let lineBuf = ""
    let settled = false
    const finish = (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) {
        err.stdout = stdout
        err.stderr = stderr
        reject(err)
      } else {
        resolve({ stdout, stderr })
      }
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* ignore */ }
      finish(new Error("WSL2 command timed out"))
    }, timeout)
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          try { child.kill() } catch { /* ignore */ }
          finish(new Error("cancelled"))
        },
        { once: true }
      )
    }
    child.stdout.on("data", (buf) => {
      const text = buf.toString("utf8")
      stdout += text
      if (onStdoutLine) {
        lineBuf += text
        let nl
        while ((nl = lineBuf.indexOf("\n")) !== -1) {
          const line = lineBuf.slice(0, nl).replace(/\r$/, "")
          lineBuf = lineBuf.slice(nl + 1)
          onStdoutLine(line)
        }
      }
    })
    child.stderr.on("data", (buf) => {
      stderr += buf.toString("utf8")
    })
    child.on("error", finish)
    child.on("close", (code) => {
      if (onStdoutLine && lineBuf.trim()) onStdoutLine(lineBuf.replace(/\r$/, ""))
      if (code === 0) finish(null)
      else finish(new Error(`WSL2 script exited with code ${code}: ${stderr.trim() || stdout.trim()}`))
    })
    child.stdin.write(script.replace(/\r\n/g, "\n") + "\n")
    child.stdin.end()
  })
}

export async function checkFairPlayRuntime({
  manifest = null,
  lib64Dir = null,
  support = null,
} = {}) {
  const sup = support || (await appleSupport())
  if (!sup.supported) {
    return { ...sup, ready: false, missing: [] }
  }
  if (sup.mode === "win-wsl2") {
    // On WSL2, libraries live inside the Linux distro's ~/.config/echovault/apple/fairplay/
    const m = manifest || readFairPlayManifest()
    try {
      const names = m.files.map((f) => f.name).concat(m.stubs || [])
      const script = [
        'DEST="$HOME/.config/echovault/apple/fairplay/rootfs/system/lib64"',
        "MISSING=0",
        ...names.map((n) => `if [ ! -s "$DEST/${n}" ]; then echo "MISSING ${n}"; MISSING=1; fi`),
        'if [ "$MISSING" -eq 0 ]; then echo "ALL_OK"; fi',
      ].join("\n")
      const { stdout } = await runWslScript(sup.distro, script, { timeout: 15000 })
      const lines = cleanWslOutput(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      const missing = lines
        .filter((l) => l.startsWith("MISSING "))
        .map((l) => l.slice("MISSING ".length).trim())
      const ready = lines.includes("ALL_OK") && missing.length === 0
      return { ...sup, ready, missing: ready ? [] : missing.length ? missing : names }
    } catch (err) {
      log.warn("appleDownloader :: WSL2 runtime check failed:", err.message)
      return { ...sup, ready: false, missing: m.files.map((f) => f.name) }
    }
  }

  const m = manifest || readFairPlayManifest()
  const dir = lib64Dir || getAppleFairPlayDirs().lib64Dir
  const missing = []
  for (const file of m.files) {
    const full = path.join(dir, file.name)
    if (!fs.existsSync(full)) {
      missing.push(file.name)
      continue
    }
    const actual = await sha256File(full).catch(() => "")
    if (actual.toLowerCase() !== file.sha256.toLowerCase()) {
      missing.push(file.name)
    }
  }
  for (const stub of m.stubs || []) {
    const full = path.join(dir, stub)
    if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
      missing.push(stub)
    }
  }
  return { ...sup, ready: missing.length === 0, missing }
}

async function downloadVerifiedFile(url, destPath, expectedSha, { fetchImpl = fetch, signal, onBytes } = {}) {
  const res = await fetchImpl(url, { signal })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path.basename(destPath)}`)

  const partPath = `${destPath}.part`
  fs.mkdirSync(path.dirname(destPath), { recursive: true })
  const hasher = crypto.createHash("sha256")
  const out = fs.createWriteStream(partPath)
  let total = 0

  try {
    for await (const chunk of res.body) {
      if (signal?.aborted) throw new Error("cancelled")
      total += chunk.byteLength
      if (total > MAX_FILE_BYTES) throw new Error(`file exceeded max size: ${path.basename(destPath)}`)
      hasher.update(chunk)
      if (!out.write(chunk)) {
        await new Promise((r) => out.once("drain", r))
      }
      if (onBytes) onBytes(chunk.byteLength)
    }
    await new Promise((resolve, reject) => {
      out.end((err) => (err ? reject(err) : resolve()))
    })
    const actual = hasher.digest("hex")
    if (actual.toLowerCase() !== expectedSha.toLowerCase()) {
      throw new Error(`SHA-256 mismatch for ${path.basename(destPath)}`)
    }
    fs.renameSync(partPath, destPath)
  } catch (err) {
    out.destroy()
    try { fs.unlinkSync(partPath) } catch { /* ignore */ }
    throw err
  }
}

/**
 * Download & verify Apple's Android FairPlay libraries into the target lib64 dir
 * (never bundled in EchoVault installers). For win-wsl2, streams verified files
 * straight into ~/.config/echovault/apple/fairplay/rootfs/system/lib64 inside WSL2.
 */
export async function installFairPlayRuntime({
  manifest = null,
  support = null,
  lib64Dir = null,
  fetchImpl = fetch,
  signal,
  onProgress = () => {},
} = {}) {
  const sup = support || (await appleSupport())
  if (!sup.supported) {
    throw new Error(`Apple Music runtime is not supported (${sup.reason})`)
  }
  const m = manifest || readFairPlayManifest()

  if (sup.mode === "win-wsl2") {
    const destExpr = `"$HOME/.config/echovault/apple/fairplay/rootfs/system/lib64"`
    const lines = [
      `set -eu`,
      `DEST=${destExpr}`,
      `mkdir -p "$DEST"`,
      `command -v sha256sum >/dev/null 2>&1`,
      `command -v curl >/dev/null 2>&1`,
    ]
    let index = 0
    for (const file of m.files) {
      index += 1
      lines.push(
        `if [ "$(sha256sum "$DEST/${file.name}" 2>/dev/null | cut -d' ' -f1)" != "${file.sha256}" ]; then ` +
        `echo "PROGRESS ${index} ${m.files.length} ${file.name}"; ` +
        `curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$DEST/.${file.name}.part" "${m.baseUrl}/${file.name}"; ` +
        `test "$(sha256sum "$DEST/.${file.name}.part" | cut -d' ' -f1)" = "${file.sha256}"; ` +
        `chmod 644 "$DEST/.${file.name}.part" && mv -f "$DEST/.${file.name}.part" "$DEST/${file.name}"; ` +
        `fi`
      )
    }
    const resDir = getAppleResourceDir()
    if (resDir) {
      const stubsWsl = toWslPathLocal(path.join(resDir, "stubs"))
      for (const stub of m.stubs || []) {
        lines.push(`cp -f "${stubsWsl}/${stub}" "$DEST/${stub}" && chmod 644 "$DEST/${stub}"`)
      }
    }
    await runWslScript(sup.distro, lines.join("\n"), {
      timeout: 10 * 60 * 1000,
      signal,
      onStdoutLine: (line) => {
        const match = line.match(/^PROGRESS (\d+) (\d+) (.+)$/)
        if (match) {
          onProgress({
            done: Number(match[1]),
            total: Number(match[2]),
            currentFile: match[3],
            bytesDone: 0,
          })
        }
      },
    })
    return { ok: true, mode: "win-wsl2", distro: sup.distro }
  }

  // Linux native download (4 concurrent workers)
  const dir = lib64Dir || getAppleFairPlayDirs().lib64Dir
  fs.mkdirSync(dir, { recursive: true })
  const todo = []
  for (const file of m.files) {
    const dest = path.join(dir, file.name)
    const valid = fs.existsSync(dest) && (await sha256File(dest).catch(() => "")) === file.sha256
    if (!valid) todo.push({ ...file, dest, url: `${m.baseUrl}/${file.name}` })
  }

  let completed = 0
  let bytesDone = 0
  let nextIdx = 0
  const inflight = [] // oldest first: a stable label instead of whichever worker spoke last
  const report = () =>
    onProgress({ done: completed, total: todo.length, currentFile: inflight[0] || "", bytesDone })

  async function worker() {
    while (nextIdx < todo.length) {
      if (signal?.aborted) throw new Error("cancelled")
      const item = todo[nextIdx++]
      inflight.push(item.name)
      report()
      try {
        await downloadVerifiedFile(item.url, item.dest, item.sha256, {
          fetchImpl,
          signal,
          onBytes: (delta) => { bytesDone += delta }, // no per-chunk IPC; UI doesn't show bytes
        })
      } finally {
        inflight.splice(inflight.indexOf(item.name), 1)
      }
      completed += 1
      report()
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, () => worker()))
  const resDir = getAppleResourceDir()
  if (resDir) {
    const stubsDir = path.join(resDir, "stubs")
    for (const stub of m.stubs || []) {
      const src = path.join(stubsDir, stub)
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(dir, stub))
      }
    }
  }
  return { ok: true, mode: "linux-native", lib64Dir: dir }
}
