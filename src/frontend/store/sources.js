// Everywhere music comes from. Each source is described once here; the sidebar,
// SourceView and the settings tiles read these descriptions.
import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { useAppleStore } from "./apple.js"

export const useSourcesStore = defineStore("sources", () => {
  const servers = ref([])
  let listening = false

  async function load() {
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
    ...(useAppleStore().signedIn
      ? [{ id: "apple", type: "apple", name: "Apple Music", icon: "apple", status: "ok", capabilities: [], view: "/apple" }]
      : []),
  ])

  return { servers, sources, load, connect, disconnect, sync }
})
