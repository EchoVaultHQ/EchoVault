import { ref, computed, watch } from "vue"
import { describeFormat } from "./audioFormat.js"
import { albumKey, albumOrder } from "./album.js"

export const SORT_FIELDS = ["default", "name", "artist", "album", "duration", "format"]

// Locale-aware, numeric-aware ("Track 2" before "Track 10"), accent/case-insensitive.
// Japanese titles follow the runtime's collation for the active locale.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

const TIER_RANK = { hires: 0, lossless: 1, lossy: 2, unknown: 3 }

function isMissing(v) {
  return v == null || v === ""
}

// Best fidelity first when ascending: hi-res, lossless, lossy, then by codec.
function compareFormat(a, b) {
  const fa = describeFormat(a)
  const fb = describeFormat(b)
  return (TIER_RANK[fa.tier] - TIER_RANK[fb.tier]) || collator.compare(fa.codec, fb.codec)
}

// resettable: a third click on a column goes back to the list's own order.
export function useTrackSort(tracksRef, storageKey, { resettable = false } = {}) {
  const stored = JSON.parse(localStorage.getItem(storageKey) || "null")
  const sortField = ref(SORT_FIELDS.includes(stored?.field) ? stored.field : "default")
  const sortDirection = ref(stored?.direction ?? "asc")

  watch([sortField, sortDirection], () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ field: sortField.value, direction: sortDirection.value })
    )
  })

  const sortedTracks = computed(() => {
    const list = tracksRef.value
    if (sortField.value === "default") return list
    const dir = sortDirection.value === "desc" ? -1 : 1
    const field = sortField.value
    const key = field === "name" ? "title" : field
    return [...list].sort((a, b) => {
      if (field === "format") return compareFormat(a, b) * dir
      if (field === "duration") return ((a.duration ?? 0) - (b.duration ?? 0)) * dir
      // tracks with no value always sort last, whichever direction is chosen
      const ma = isMissing(a[key])
      const mb = isMissing(b[key])
      if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1
      const byValue = collator.compare(String(a[key]), String(b[key])) * dir
      if (byValue || field !== "album") return byValue
      // inside an album the songs keep their own order, whichever way it sorts
      return albumKey(a).localeCompare(albumKey(b)) || albumOrder(a, b)
    })
  })

  function setSortField(field) {
    sortField.value = field
  }

  function setSortDirection(direction) {
    sortDirection.value = direction
  }

  // Header click: a new column sorts ascending, the same column flips direction.
  function toggleSort(field) {
    if (resettable && sortField.value === field && sortDirection.value === "desc") {
      sortField.value = "default"
      sortDirection.value = "asc"
    } else if (sortField.value === field) {
      sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc"
    } else {
      sortField.value = field
      sortDirection.value = "asc"
    }
  }

  return { sortField, sortDirection, sortedTracks, setSortField, setSortDirection, toggleSort }
}
