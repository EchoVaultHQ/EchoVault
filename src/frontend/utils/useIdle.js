import { onMounted, onUnmounted, ref } from "vue"

const EVENTS = ["pointermove", "pointerdown", "keydown", "wheel"]

// True once nothing has been touched for `delay` ms. Never while keyboard focus
// is visible: the focused control must not fade from under the user.
export function useIdle(delay = 3000) {
  const idle = ref(false)
  let timer = null

  const focusVisible = () => {
    try {
      return Boolean(document.querySelector(":focus-visible"))
    } catch {
      return false
    }
  }
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (focusVisible()) arm()
      else idle.value = true
    }, delay)
  }
  const wake = () => {
    idle.value = false
    arm()
  }

  onMounted(() => {
    EVENTS.forEach((name) => window.addEventListener(name, wake, { passive: true }))
    arm()
  })
  onUnmounted(() => {
    EVENTS.forEach((name) => window.removeEventListener(name, wake))
    clearTimeout(timer)
  })

  return { idle }
}
