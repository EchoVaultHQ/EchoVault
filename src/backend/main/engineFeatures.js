// What the installed engine can do beyond protocol 1's first release. The
// protocol version does not change for additive commands, so it is probed, and
// remembered for the scanner (which runs before any engine is started).
import fs from "node:fs"
import path from "node:path"
import { setDsdImport } from "../utils/audioFormats.js"
import log from "../../logger.js"

const fileIn = (userData) => path.join(userData, "engine", "features.json")

/** Apply what an earlier run learned. */
export function loadEngineFeatures(userData) {
  try {
    setDsdImport(JSON.parse(fs.readFileSync(fileIn(userData), "utf-8")).phase4)
  } catch {
    // Nothing learned yet.
  }
}

/**
 * `set_spectrum` arrived together with DSD, DoP and analysis: an engine that
 * accepts it has them all.
 */
export async function probeEngineFeatures(engine, userData) {
  let phase4 = false
  try {
    await engine.request("set_spectrum", { bands: 0 })
    phase4 = true
  } catch {
    // An older engine.
  }
  setDsdImport(phase4)
  if (userData) {
    try {
      fs.mkdirSync(path.dirname(fileIn(userData)), { recursive: true })
      fs.writeFileSync(fileIn(userData), JSON.stringify({ phase4 }))
    } catch (err) {
      log.warn(`engine :: could not remember engine features :: ${err.message}`)
    }
  }
  return { phase4 }
}
