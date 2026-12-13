import { defineStore } from "pinia"
import { ref } from "vue"

export const useUpdateStore = defineStore("update", () => {
  const available = ref(false)
  const version = ref("")
  const url = ref("")
  const checked = ref(false)
  const failed = ref(false)

  function setResult(result) {
    available.value = Boolean(result?.available)
    version.value = result?.version || ""
    url.value = result?.url || ""
    failed.value = Boolean(result?.failed)
    checked.value = !failed.value
  }

  async function checkNow() {
    const result = await window.api.checkForUpdates()
    setResult(result)
    return result
  }

  return { available, version, url, checked, failed, setResult, checkNow }
})
