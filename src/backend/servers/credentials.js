// Server sign-ins, encrypted with the OS keychain. Without one they live only
// as long as the app does.
import fs from "node:fs"

export function createCredentials({ safeStorage, filePath }) {
  const memory = new Map()
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(filePath, "utf-8"))
    } catch {
      return {}
    }
  }
  const write = (all) => fs.writeFileSync(filePath, JSON.stringify(all), { mode: 0o600 })

  return {
    save(serverId, secret) {
      memory.set(serverId, secret)
      if (!safeStorage.isEncryptionAvailable()) return
      write({ ...read(), [serverId]: safeStorage.encryptString(JSON.stringify(secret)).toString("base64") })
    },
    load(serverId) {
      if (memory.has(serverId)) return memory.get(serverId)
      const stored = read()[serverId]
      if (!stored || !safeStorage.isEncryptionAvailable()) return null
      try {
        return JSON.parse(safeStorage.decryptString(Buffer.from(stored, "base64")))
      } catch {
        return null
      }
    },
    remove(serverId) {
      memory.delete(serverId)
      const all = read()
      if (!(serverId in all)) return
      delete all[serverId]
      write(all)
    },
  }
}
