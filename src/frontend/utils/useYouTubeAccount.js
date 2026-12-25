import { ref } from "vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"

// Shared so the Connectors tile and its card agree.
const signedIn = ref(false)
const signingIn = ref(false)
const error = ref("") // "" | "failed" | "no-browser"

export function useYouTubeAccount() {
  async function refresh() {
    signedIn.value = Boolean((await window.api.youtube?.status().catch(() => null))?.signedIn)
  }
  async function signIn() {
    signingIn.value = true
    error.value = ""
    const reply = await window.api.youtube.signIn().catch(() => ({ ok: false }))
    signingIn.value = false
    signedIn.value = reply.ok
    if (reply.ok) useYouTubeLibrary().load(true)
    error.value = reply.ok ? "" : reply.error === "no-browser" ? "no-browser" : "failed"
  }
  async function signOut() {
    await window.api.youtube.signOut()
    useYouTubeLibrary().reset()
    signedIn.value = false
  }
  return { signedIn, signingIn, error, refresh, signIn, signOut }
}
