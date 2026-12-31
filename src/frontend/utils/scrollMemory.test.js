import { describe, it, expect } from "vitest"
import { rememberScroll } from "./scrollMemory.js"

function fakeRouter() {
  const before = []
  const after = []
  return {
    beforeEach: (fn) => (before.push(fn), () => {}),
    afterEach: (fn) => (after.push(fn), () => {}),
    async go(to, from) {
      const route = (path) => ({ path, fullPath: path })
      before.forEach((fn) => fn(route(to), route(from)))
      await Promise.all(after.map((fn) => fn(route(to), route(from))))
    },
  }
}

describe("rememberScroll", () => {
  it("starts a new page at the top and restores on Back", async () => {
    const el = { scrollTop: 400, scrollHeight: 2000, clientHeight: 500 }
    const router = fakeRouter()
    const stop = rememberScroll(router, () => el)
    await router.go("/library/album/x", "/library")
    expect(el.scrollTop).toBe(0)
    window.dispatchEvent(new Event("popstate"))
    await router.go("/library", "/library/album/x")
    expect(el.scrollTop).toBe(400)
    stop()
  })
})
