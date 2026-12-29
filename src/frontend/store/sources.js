// Everywhere music comes from. Each source is described once here; the sidebar,
// SourceView and the settings tiles read these descriptions.
import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { useAppleStore } from "./apple.js"

export const useSourcesStore = defineStore("sources", () => {
  const servers = ref([])
  let listening = false
  const spotifyAvailable = ref(false)

  async function load() {
    window.api.spotify?.available().then((found) => (spotifyAvailable.value = found))
    if (!window.api.servers) return
    if (!listening) {
      listening = true
      window.api.servers.onStatus((server) => {
        const at = servers.value.findIndex((s) => s.id === server.id)
        if (at < 0) servers.value.push(server)
        else servers.value[at] = server
      })
    }
    servers.value = (await window.api.servers.list()) || []
  }

  async function connect(input) {
    const result = await window.api.servers.connect(input)
    if (result.ok) await load()
    return result
  }

  async function disconnect(id) {
    await window.api.servers.disconnect(id)
    await load()
  }

  const sync = (id) => window.api.servers.sync(id)

  // `view` sends a source to a screen of its own instead of SourceView.
  const sources = computed(() => [
    { id: "local", type: "local", name: null, icon: "local", status: "ok", capabilities: [] },
    ...servers.value.map((s) => ({
      id: String(s.id),
      type: s.type,
      name: s.name,
      icon: "server",
      status: s.status,
      capabilities: ["sync"],
    })),
    // Always there: searching and playing need no account.
    { id: "youtube", type: "youtube", name: "YouTube Music", icon: "youtube", status: "ok", capabilities: [], view: "/youtube" },
    // only where the Spotify helper has been built
    ...(spotifyAvailable.value
      ? [{ id: "spotify", type: "spotify", name: "Spotify", icon: "spotify", status: "ok", capabilities: [], view: "/spotify" }]
      : []),
    ...(useAppleStore().signedIn
      ? [{ id: "apple", type: "apple", name: "Apple Music", icon: "apple", status: "ok", capabilities: [], view: "/apple" }]
      : []),
  ])

  // The tabs of the Sources page. Apple Music is there signed in or not: this is the way to its screen.
  const tabs = computed(() => [
    ...sources.value.filter((s) => s.id !== "apple").map((s) => ({ ...s, to: s.view ?? `/source/${s.id}` })),
    { id: "apple", type: "apple", name: "Apple Music", to: "/apple" },
  ])

  const LAST = "sources:last"
  const last = ref(localStorage.getItem(LAST))
  function remember(path) {
    last.value = path
    localStorage.setItem(LAST, path)
  }
  // where the rail button goes: the last source, unless it has since been removed
  const entry = computed(() => (tabs.value.some((s) => s.to === last.value) ? last.value : "/source/local"))

  return { servers, sources, tabs, entry, remember, load, connect, disconnect, sync }
})
