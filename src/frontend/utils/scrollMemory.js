// Back and Forward return to where you were; a new page starts at the top.
import { nextTick } from "vue"

// these pages restore their own scroll (they are kept alive)
const OWN = ["/search", "/apple"]

export function rememberScroll(router, scroller = () => document.querySelector(".content-area")) {
  const saved = new Map()
  let popped = false
  let token = 0
  const onPop = () => (popped = true)
  window.addEventListener("popstate", onPop)

  const stopSave = router.beforeEach((to, from) => {
    const el = scroller()
    if (el) saved.set(from.fullPath, el.scrollTop)
  })

  const stopRestore = router.afterEach(async (to, from) => {
    const back = popped
    popped = false
    const mine = ++token
    if (to.path === from.path || OWN.includes(to.path)) return
    // the Artists page swaps between grid and detail itself
    if (to.path.startsWith("/artists") && from.path.startsWith("/artists")) return
    const top = back ? (saved.get(to.fullPath) ?? 0) : 0
    await nextTick()
    // the page fills in after its data loads: wait, a second at most
    const apply = (tries) => {
      const el = scroller()
      if (!el || mine !== token) return
      if (tries > 0 && el.scrollHeight - el.clientHeight < top) return requestAnimationFrame(() => apply(tries - 1))
      el.scrollTop = top
    }
    apply(60)
  })

  return () => {
    window.removeEventListener("popstate", onPop)
    stopSave()
    stopRestore()
  }
}
