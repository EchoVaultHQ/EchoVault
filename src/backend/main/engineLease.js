import { startEngine, stopEngine, getEngine } from "./engine.js"

// The engine process is shared: playback uses it, and so does the loudness
// scan (which must work while the standard player is the one making sound).
// Each user holds a lease, and the process stops only when the last one lets go.
const holders = new Set()

/** Start the engine if needed and hold it for `holder`. Rejects like startEngine. */
export async function leaseEngine(holder, opts) {
  const engine = await startEngine(opts)
  holders.add(holder)
  return engine
}

/**
 * Let go of the engine. Returns true if the process was stopped, false if
 * someone else still holds it (it is then told to stop playing, so a track the
 * releasing holder left loaded does not carry on in the background).
 */
export async function releaseEngine(holder) {
  holders.delete(holder)
  if (holders.size === 0) {
    await stopEngine()
    return true
  }
  try {
    await getEngine()?.request("stop")
  } catch {
    // not running, or stopping: nothing left to silence
  }
  return false
}

export function engineHolders() {
  return [...holders]
}
