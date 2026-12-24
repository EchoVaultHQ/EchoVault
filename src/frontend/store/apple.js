import { defineStore } from "pinia"
import { computed, ref } from "vue"

export const useAppleStore = defineStore("apple", () => {
  const supported = ref(false)
  const drmReady = ref(true)
  const signedIn = ref(false)
  const storefront = ref(null)
  const secureStorageAvailable = ref(true)

  const authStep = ref("idle") // 'idle' | 'busy' | 'done' | 'failed'
  const error = ref(null)

  const homeShelves = ref([])
  const libraryItems = ref([])
  const radioStations = ref([])
  const pendingCard = ref(null) // a card another page asked /apple to open
  const lovedIds = ref([]) // catalog ids favorited this session (the API can't un-favorite)
  // Library lists are paged: one page of LIBRARY_PAGE_SIZE items at a time keeps
  // the DOM small (hundreds of covers made scrolling janky).
  const LIBRARY_PAGE_SIZE = 50
  const libraryPage = ref(0)
  const libraryTotal = ref(null) // null when the API gave no total
  const libraryHasNext = ref(false)
  const libraryPageCount = computed(() =>
    libraryTotal.value != null
      ? Math.max(1, Math.ceil(libraryTotal.value / LIBRARY_PAGE_SIZE))
      : libraryPage.value + 1 + (libraryHasNext.value ? 1 : 0)
  )
  const loading = ref(false)

  let unsubs = []

  function bindListeners() {
    if (unsubs.length > 0 || !window.api?.apple) return
    unsubs.push(
      window.api.apple.onAuthState((data) => {
        if (typeof data.signedIn === "boolean") signedIn.value = data.signedIn
        if ("storefront" in data) storefront.value = data.storefront
      })
    )
  }

  async function fetchStatus() {
    if (!window.api?.apple) return
    bindListeners()
    const status = await window.api.apple.getStatus()
    supported.value = Boolean(status.supported)
    drmReady.value = status.drmReady !== false
    signedIn.value = Boolean(status.signedIn)
    storefront.value = status.storefront || null
    secureStorageAvailable.value = status.secureStorageAvailable !== false
  }

  async function signIn() {
    error.value = null
    authStep.value = "busy"
    const res = await window.api.apple.signIn()
    if (res?.step === "done") {
      authStep.value = "done"
      await fetchStatus()
    } else if (res?.step === "cancelled") {
      authStep.value = "idle"
    } else {
      authStep.value = "failed"
      error.value = res?.message || "Sign-in failed"
    }
    return res
  }

  async function signOut() {
    await window.api.apple.signOut()
    authStep.value = "idle"
    error.value = null
    homeShelves.value = []
    libraryItems.value = []
    libraryHasNext.value = false
    libraryPage.value = 0
    libraryTotal.value = null
    lovedIds.value = []
    await fetchStatus()
  }

  async function loadHome() {
    loading.value = true
    error.value = null
    try {
      const res = await window.api.apple.getHome()
      homeShelves.value = res?.shelves || []
    } catch (err) {
      error.value = err.message
    } finally {
      loading.value = false
    }
  }

  async function loadLibrary(section = "songs", page = 0) {
    loading.value = true
    error.value = null
    libraryItems.value = [] // never show the previous section's items in the new layout
    libraryHasNext.value = false
    try {
      const res = await window.api.apple.getLibrary({
        section,
        limit: LIBRARY_PAGE_SIZE,
        offset: page * LIBRARY_PAGE_SIZE,
      })
      libraryItems.value = res?.items || []
      libraryPage.value = page
      libraryTotal.value = Number.isFinite(res?.total) ? res.total : null
      libraryHasNext.value = Boolean(res?.next)
    } catch (err) {
      error.value = err.message
    } finally {
      loading.value = false
    }
  }

  function catalogIdOf(song) {
    const id = String(song?.catalog_id || song?.apple_id || "")
    return /^\d+$/.test(id) ? id : null
  }

  function isLoved(song) {
    const id = catalogIdOf(song)
    return song?.isLiked === true || (Boolean(id) && lovedIds.value.includes(id))
  }

  async function loveSong(song) {
    const id = catalogIdOf(song)
    if (!id || lovedIds.value.includes(id)) return false
    const res = await window.api.apple.setFavorite(id, true)
    if (res?.ok) lovedIds.value = [...lovedIds.value, id]
    return Boolean(res?.ok)
  }

  async function unloveSong(song) {
    const id = catalogIdOf(song)
    if (!id) return false
    const res = await window.api.apple.setFavorite(id, false)
    if (res?.ok) lovedIds.value = lovedIds.value.filter((x) => x !== id)
    return Boolean(res?.ok)
  }

  async function loadRadio() {
    loading.value = true
    error.value = null
    try {
      radioStations.value = (await window.api.apple.getRadio()) || []
    } catch (err) {
      error.value = err.message
    } finally {
      loading.value = false
    }
  }

  return {
    supported,
    drmReady,
    signedIn,
    storefront,
    secureStorageAvailable,
    authStep,
    error,
    homeShelves,
    libraryItems,
    radioStations,
    pendingCard,
    lovedIds,
    catalogIdOf,
    isLoved,
    loveSong,
    unloveSong,
    libraryPage,
    libraryPageCount,
    libraryTotal,
    libraryHasNext,
    loading,
    fetchStatus,
    signIn,
    signOut,
    loadHome,
    loadLibrary,
    loadRadio,
  }
})
