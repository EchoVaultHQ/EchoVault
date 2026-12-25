import { nextTick, ref, watch, computed } from "vue"
import { useRoute, useRouter } from "vue-router"

// A tab's front page and the views it opens (?view=). Openers carry
// data-view="<id>" so the keyboard lands back on them.
export function useSubView() {
  const route = useRoute()
  const router = useRouter()
  const view = computed(() => route.query.view || "")
  const backEl = ref(null)

  function show(id) {
    const { view: _old, ...query } = route.query
    router.push({ query: id ? { ...query, view: id } : query })
  }

  watch(view, (id, previous) =>
    nextTick(() => {
      if (id) backEl.value?.$el.focus({ preventScroll: true })
      else if (previous) document.querySelector(`[data-view="${previous}"]`)?.focus({ preventScroll: true })
    }),
  )

  return { view, show, backEl }
}
