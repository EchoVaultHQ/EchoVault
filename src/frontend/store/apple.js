import { defineStore } from "pinia"
import { computed, ref } from "vue"

export const useAppleStore = defineStore("apple", () => {
  const supported = ref(false)
  const mode = ref(null) // 'linux-native' | 'win-wsl2' | null
  const distro = ref(null)
  const reason = ref(null)
  const helperPresent = ref(false)
  const helperState = ref("stopped")
  const runtimeReady = ref(false)
  const signedIn = ref(false)
  const storefront = ref(null)
  const quality = ref("hires")
  const secureStorageAvailable = ref(true)

  const installing = ref(false)
  const setupProgress = ref(null) // { done, total, currentFile }
  const authStep = ref("idle") // 'idle' | 'busy' | 'needs_code' | 'done' | 'failed'
  const error = ref(null)

  const homeShelves = ref([])
  const searchResults = ref({ songs: [], albums: [], artists: [], playlists: [] })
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
      window.api.apple.onSetupProgress((data) => {
        setupProgress.value = data
      }),
      window.api.apple.onAuthState((data) => {
        if (typeof data.helperState === "string") helperState.value = data.helperState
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
    mode.value = status.mode || null
    distro.value = status.distro || null
    reason.value = status.reason || null
    helperPresent.value = Boolean(status.helperPresent)
    helperState.value = status.helperState || "stopped"
    runtimeReady.value = Boolean(status.runtimeReady)
    signedIn.value = Boolean(status.signedIn)
    storefront.value = status.storefront || null
    quality.value = status.quality || "hires"
    secureStorageAvailable.value = status.secureStorageAvailable !== false
  }

  async function recheckEnv() {
    if (!window.api?.apple) return
    await window.api.apple.recheckEnv()
    await fetchStatus()
  }

  async function installRuntime() {
    if (!window.api?.apple || installing.value) return
    installing.value = true
    error.value = null
    setupProgress.value = null
    try {
      const res = await window.api.apple.installRuntime()
      if (!res?.ok) error.value = res?.error || "Install failed"
      await fetchStatus()
    } finally {
      installing.value = false
    }
  }

  async function cancelInstall() {
    if (!window.api?.apple) return
    await window.api.apple.cancelInstall()
    installing.value = false
  }

  async function signIn(appleId, password) {
    error.value = null
    authStep.value = "busy"
    const res = await window.api.apple.signIn(appleId, password)
    if (res?.step === "needs_code") {
      authStep.value = "needs_code"
      return res
    }
    if (res?.step === "done") {
      authStep.value = "done"
      await fetchStatus()
      return res
    }
    authStep.value = "failed"
    error.value = res?.message || "Sign-in failed"
    return res
  }

  async function submitCode(code) {
    error.value = null
    authStep.value = "busy"
    const res = await window.api.apple.submitCode(code)
    if (res?.step === "done") {
      authStep.value = "done"
      await fetchStatus()
      return res
    }
    if (res?.step === "needs_code" || res?.step === "code_retry") {
      authStep.value = "needs_code"
      error.value = res.expired ? "The code expired" : "That code didn't work"
      return res
    }
    authStep.value = "failed"
    error.value = res?.message || "Verification failed"
    return res
  }

  async function resendCode() {
    error.value = null
    const res = await window.api.apple.resendCode()
    if (res?.step === "needs_code") {
      authStep.value = "needs_code"
      return res
    }
    error.value = res?.message || "Could not resend code"
    return res
  }

  async function cancelSignIn() {
    await window.api.apple.cancelSignIn()
    authStep.value = "idle"
    error.value = null
  }

  async function signOut(scope = "account") {
    await window.api.apple.signOut(scope)
    authStep.value = "idle"
    error.value = null
    homeShelves.value = []
    searchResults.value = { songs: [], albums: [], artists: [], playlists: [] }
    libraryItems.value = []
    libraryHasNext.value = false
    libraryPage.value = 0
    libraryTotal.value = null
    lovedIds.value = []
    await fetchStatus()
  }

  async function setQuality(pref) {
    const res = await window.api.apple.setQuality(pref)
    if (res?.ok) quality.value = res.quality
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

  async function runSearch(query) {
    loading.value = true
    error.value = null
    searchResults.value = { songs: [], albums: [], artists: [], playlists: [] }
    try {
      searchResults.value = await window.api.apple.search(query)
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
    mode,
    distro,
    reason,
    helperPresent,
    helperState,
    runtimeReady,
    signedIn,
    storefront,
    quality,
    secureStorageAvailable,
    installing,
    setupProgress,
    authStep,
    error,
    homeShelves,
    searchResults,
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
    recheckEnv,
    installRuntime,
    cancelInstall,
    signIn,
    submitCode,
    resendCode,
    cancelSignIn,
    signOut,
    setQuality,
    loadHome,
    runSearch,
    loadLibrary,
    loadRadio,
  }
})
