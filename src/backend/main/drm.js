import log from "../../logger.js"

let ready = Promise.resolve(false)

// `components` exists only in the castlabs Electron build. Never awaited before
// the window opens: a first launch offline must still start the app.
export function startDrm(components) {
  ready = components
    ? components.whenReady().then(
        () => {
          log.info("drm :: widevine ready", JSON.stringify(components.status()))
          return true
        },
        (err) => {
          log.warn("drm :: widevine unavailable:", err.message)
          return false
        }
      )
    : Promise.resolve(false)
  return ready
}

export function whenDrmReady() {
  return ready
}
