import { defineStore } from "pinia"
import { computed, ref } from "vue"

// Bump the version to show the tour again to everyone (e.g. after a big redesign).
export const TOUR_STORAGE_KEY = "onboarding-completed:v1"

// One entry per stop. `target` is a [data-tour] value; a step without one (or whose
// target is not on screen) is shown centred. `last` marks the step that hands off to
// adding music instead of just closing.
export const TOUR_STEPS = [
  { id: "welcome", target: null },
  { id: "folders", target: "folders", placement: "right" },
  { id: "enhance", target: "enhance", placement: "right" },
  { id: "browse", target: "browse", placement: "right" },
  { id: "playlists", target: "library", placement: "right" },
  { id: "player", target: "player", placement: "top" },
  { id: "sound", target: "settings", placement: "bottom" },
  { id: "engine", target: "settings", placement: "bottom" },
  { id: "ready", target: null, last: true },
]

function read() {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function write() {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, "1")
  } catch {
    // storage unavailable: the tour may show again next launch, which is harmless
  }
}

export const useTourStore = defineStore("tour", () => {
  const active = ref(false)
  const index = ref(0)

  const steps = TOUR_STEPS
  const step = computed(() => steps[index.value])
  const isFirst = computed(() => index.value === 0)
  const isLast = computed(() => index.value === steps.length - 1)

  function start() {
    index.value = 0
    active.value = true
  }

  function next() {
    if (index.value < steps.length - 1) index.value += 1
  }

  function prev() {
    if (index.value > 0) index.value -= 1
  }

  // Skipping, finishing and Escape all count as "seen": the tour never nags.
  function finish() {
    active.value = false
    write()
  }

  const hasSeen = () => read()

  // First launch only. Someone who already has folders is an existing user who updated,
  // not a newcomer, so they are marked as seen without being interrupted.
  async function maybeAutoStart() {
    if (read() || active.value) return false
    let folders = []
    try {
      folders = await window.api.getFolders()
    } catch {
      folders = []
    }
    if (Array.isArray(folders) && folders.length > 0) {
      write()
      return false
    }
    start()
    return true
  }

  return { active, index, steps, step, isFirst, isLast, start, next, prev, finish, hasSeen, maybeAutoStart }
})
