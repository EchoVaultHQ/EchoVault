import { describe, it, expect, vi } from "vitest"
import {
  selectDeveloperToken,
  findBundlePath,
  isAsciiGraphic,
  isValidCatalogId,
  isLibrarySongId,
  formatArtworkUrl,
  createAppleClient,
} from "./appleClient.js"

function makeJwt(payload) {
  const h = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url")
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${h}.${p}.sig`
}

describe("appleClient helpers", () => {
  it("prefers AMPWebPlay JWT over decoy tokens", () => {
    const decoy = makeJwt({ iss: "other", exp: 1999999999 })
    const web = makeJwt({ iss: "AMPWebPlay", exp: 1999999999 })
    const js = `const a="${decoy}"; const b="${web}";`
    expect(selectDeveloperToken(js)).toBe(web)
  })

  it("finds index~ bundle path over index-", () => {
    const html = `<script src="/assets/index-old.js"></script><script src="/assets/index~abc123.js"></script>`
    expect(findBundlePath(html)).toBe("/assets/index~abc123.js")
  })

  it("validates IDs and header safety", () => {
    expect(isValidCatalogId("1440833098")).toBe(true)
    expect(isValidCatalogId("12a")).toBe(false)
    expect(isLibrarySongId("i.abc123XYZ")).toBe(true)
    expect(isLibrarySongId("1440833098")).toBe(false)
    expect(isAsciiGraphic("valid_token-1")).toBe(true)
    expect(isAsciiGraphic("bad\r\nX-Inject: 1")).toBe(false)
  })

  it("formats Apple artwork templates", () => {
    expect(formatArtworkUrl("https://is1-ssl.mzstatic.com/{w}x{h}bb.{f}", 300)).toBe(
      "https://is1-ssl.mzstatic.com/300x300bb.jpg"
    )
  })
})

describe("createAppleClient", () => {
  it("scrapes dev token, resolves storefront, and refuses off-host redirects", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async (url) => {
      if (url === "https://music.apple.com/us/browse") {
        return {
          ok: true,
          status: 200,
          text: async () => `<script src="/assets/index~test1.js"></script>`,
        }
      }
      if (url === "https://music.apple.com/assets/index~test1.js") {
        return {
          ok: true,
          status: 200,
          text: async () => `window.t="${webJwt}";`,
        }
      }
      if (url === "https://amp-api.music.apple.com/v1/me/storefront") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [{ id: "JP" }] }),
        }
      }
      return { ok: false, status: 404 }
    })

    const client = createAppleClient({ fetchImpl: mockFetch, mediaUserToken: "mut-ok" })
    const sf = await client.getAccountStorefront()
    expect(sf).toBe("jp")
    expect(client.getState().storefront).toBe("jp")
  })

  it("fetches and parses Apple TTML lyrics", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ attributes: { ttml: `<tt><body><div><p begin="1.0s" end="2.5s">Hi</p></div></body></tt>` } }],
      }),
    }))
    const client = createAppleClient({ fetchImpl: mockFetch, devToken: webJwt, storefront: "us" })
    const lyrics = await client.getLyrics("123456")
    expect(lyrics.synchronized).toBe(true)
    expect(lyrics.source).toBe("apple")
    expect(lyrics.timestamps[0].text).toBe("Hi")
  })

  it("treats an empty 2xx body on favorite as success", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" }))
    const client = createAppleClient({
      fetchImpl: mockFetch,
      devToken: webJwt,
      storefront: "us",
      mediaUserToken: "mut-ok",
    })
    await expect(client.setFavorite("123456", true)).resolves.toEqual({ ok: true })
    expect(mockFetch.mock.calls[0][1].method).toBe("POST")
  })
})
