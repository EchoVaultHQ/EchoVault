import { describe, it, expect, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useYouTubeAccount } from "./useYouTubeAccount.js"

describe("useYouTubeAccount name", () => {
  it("shows who is signed in, and forgets on sign-out", async () => {
    setActivePinia(createPinia())
    window.api = {
      youtube: {
        status: vi.fn(async () => ({ signedIn: true })),
        account: vi.fn(async () => ({ ok: true, name: "@me" })),
        signOut: vi.fn(),
      },
    }
    const account = useYouTubeAccount()
    await account.refresh()
    expect(account.name.value).toBe("@me")
    await account.signOut()
    expect(account.name.value).toBe("")
  })
})
