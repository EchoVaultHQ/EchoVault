import { computed, ref, watch } from "vue"

/** Selected rows of `list`; ids that leave the list are dropped. */
export function useSelection(list) {
  const selectedIds = ref([])
  const selected = computed(() => {
    const ids = new Set(selectedIds.value)
    return list.value.filter((x) => ids.has(x.id))
  })
  watch(list, (rows) => {
    const have = new Set(rows.map((x) => x.id))
    const kept = selectedIds.value.filter((id) => have.has(id))
    if (kept.length !== selectedIds.value.length) selectedIds.value = kept
  })
  return { selectedIds, selected }
}
