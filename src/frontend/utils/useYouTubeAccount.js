import { ref } from "vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"

// Shared so the Connectors tile and its card agree.
const signedIn = ref(false)
const signingIn = ref(false)
const name = ref("") // "" until known
const error = ref("") // "" | "failed" | "no-browser"

export function useYouTubeAccount() {
  async function loadName() {
    const reply = signedIn.value ? await window.api.youtube.account?.().catch(() => null) : null
    name.value = reply?.name ?? ""
  }
  async function refresh() {
    signedIn.value = Boolean((await window.api.youtube?.status().catch(() => null))?.signedIn)
    await loadName()
  }
  async function signIn() {
    signingIn.value = true
    error.value = ""
    const reply = await window.api.youtube.signIn().catch(() => ({ ok: false }))
    signingIn.value = false
    signedIn.value = reply.ok
    if (reply.ok) useYouTubeLibrary().load(true)
    error.value = reply.ok ? "" : reply.error === "no-browser" ? "no-browser" : "failed"
    await loadName()
  }
  async function signOut() {
    await window.api.youtube.signOut()
    useYouTubeLibrary().reset()
    signedIn.value = false
    name.value = ""
  }
  return { name, signedIn, signingIn, error, refresh, signIn, signOut }
}
