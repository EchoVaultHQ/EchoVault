import { computed, ref, watch } from "vue"
import { useAppleStore } from "../store/apple.js"

const empty = () => ({ songs: [], albums: [], artists: [], playlists: [] })

// Apple Music catalog results for a query ref, kept apart from the local search
// so a slow or failing Apple request never holds local results back.
export function useAppleSearch(queryRef) {
  const appleStore = useAppleStore()
  const connected = computed(() => appleStore.signedIn)
  const results = ref(empty())
  const loading = ref(false)
  const failed = ref(false)
  let seq = 0

  async function run() {
    const mine = ++seq
    const q = (queryRef.value || "").trim()
    results.value = empty()
    failed.value = false
    loading.value = Boolean(q) && connected.value
    if (!loading.value) return
    try {
      const res = await window.api.apple.search(q)
      if (mine === seq) results.value = { ...empty(), ...res }
    } catch (err) {
      if (mine !== seq) return
      failed.value = true
      window.api?.warn?.(`search :: apple search failed: ${err?.message || err}`)
    } finally {
      if (mine === seq) loading.value = false
    }
  }

  watch([queryRef, connected], run, { immediate: true })
  appleStore.fetchStatus().catch((err) => window.api?.warn?.(`search :: apple status failed: ${err?.message || err}`))

  return { connected, results, loading, failed, retry: run }
}
