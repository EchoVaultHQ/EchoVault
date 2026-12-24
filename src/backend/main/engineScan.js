import readline from "node:readline"
import { spawn as nodeSpawn } from "node:child_process"
import log from "../../logger.js"
import { bundledEnginePath } from "./engineInstall.js"

const camel = (object) =>
  object &&
  Object.fromEntries(Object.entries(object).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]))

/**
 * Run `library_scan` in an engine process of its own, so playback is untouched
 * and cancelling is just killing it. `onMessage` gets `{ type: "total" | "dir" |
 * "file" | "error", ... }` in order and is awaited, which holds the engine back.
 * Rejects unless the engine reports the scan complete.
 */
export async function runLibraryScan(
  { roots, extensions, coverDir, known },
  { onMessage, signal, binaryPath = bundledEnginePath(), spawn = nodeSpawn } = {}
) {
  if (!binaryPath) throw new Error("the audio engine is missing from this install")
  if (signal?.aborted) throw new Error("scan canceled")

  const child = spawn(binaryPath, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  const reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
  const lines = reader[Symbol.asyncIterator]()
  let failure = null
  const closed = new Promise((resolve) => {
    child.once("close", resolve)
    // A binary that cannot start never ends its stdout: end the reading here.
    child.once("error", (err) => {
      failure = err
      reader.close()
      resolve(-1)
    })
  })
  child.stderr.on("data", (d) => log.debug("engineScan ::", String(d).trimEnd()))
  child.stdin.on("error", () => {}) // the exit code says what happened

  const abort = () => child.kill()
  signal?.addEventListener("abort", abort)
  let done = false
  try {
    child.stdin.write(
      JSON.stringify({
        id: 1,
        cmd: "library_scan",
        roots,
        extensions,
        cover_dir: coverDir,
        known: known.map((k) => ({ path: k.path, size: k.size, mtime_ms: k.mtimeMs })),
      }) + "\n"
    )
    for await (const line of { [Symbol.asyncIterator]: () => lines }) {
      if (signal?.aborted) break
      const { event, id: _id, tags, ...rest } = JSON.parse(line)
      if (event === "error") throw new Error(`the engine refused the scan: ${rest.message}`)
      if (event === "library_done") {
        done = true
        child.stdin.end(JSON.stringify({ cmd: "shutdown" }) + "\n")
      } else if (event.startsWith("library_")) {
        const message = { type: event.slice("library_".length), ...camel(rest) }
        if (tags !== undefined) message.tags = camel(tags)
        await onMessage(message)
      }
    }
    if (signal?.aborted) throw new Error("scan canceled")
    const code = await closed
    if (failure) throw new Error(`the audio engine could not be started: ${failure.message}`)
    if (!done) throw new Error(`incomplete scan: the engine exited with code ${code}`)
  } catch (err) {
    child.kill()
    throw err
  } finally {
    signal?.removeEventListener("abort", abort)
  }
}
