import { defineStore } from "pinia"
import { ref } from "vue"

export const useUpdateStore = defineStore("update", () => {
  const available = ref(false)
  const version = ref("")
  const url = ref("")
  const checked = ref(false)
  const failed = ref(false)
  const installable = ref(false)
  const phase = ref("idle") // idle | downloading | ready | error

  function setResult(result) {
    available.value = Boolean(result?.available)
    version.value = result?.version || ""
    url.value = result?.url || ""
    installable.value = Boolean(result?.installable)
    failed.value = Boolean(result?.failed)
    checked.value = !failed.value
  }

  async function checkNow() {
    const result = await window.api.checkForUpdates()
    setResult(result)
    return result
  }

  async function download() {
    phase.value = "downloading"
    const result = await window.api.downloadUpdate()
    phase.value = result?.success ? "ready" : "error"
  }

  return { available, version, url, checked, failed, installable, phase, setResult, checkNow, download }
})
