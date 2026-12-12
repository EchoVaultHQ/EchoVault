import { defineStore } from "pinia"
import { ref, watch } from "vue"
import { usePlayerStore } from "./player.js"
import { extractPalette, albumColors } from "../utils/palette.js"

const css = ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`

// Watches the playing track's cover and publishes its colours as --album-*
// variables on <html>. The Album theme and the ambient glow consume them;
// they are @property-registered (styles/album.css) so changes tween.
export const useDynamicColorStore = defineStore("dynamicColor", () => {
  const player = usePlayerStore()
  const palette = ref(null)
  const ambientEnabled = ref(localStorage.getItem("ambient") !== "0")

  function apply(p) {
    const style = document.documentElement.style
    const vars = p
      ? (() => {
          const c = albumColors(p)
          return {
            "--album-accent": css(c.accent),
            "--album-accent-contrast": css(c.accentContrast),
            "--album-s0": css(c.s0),
            "--album-s1": css(c.s1),
            "--album-s2": css(c.s2),
            "--album-s3": css(c.s3),
          }
        })()
      : null
    for (const name of ["--album-accent", "--album-accent-contrast", "--album-s0", "--album-s1", "--album-s2", "--album-s3"]) {
      if (vars) style.setProperty(name, vars[name])
      else style.removeProperty(name)
    }
  }

  let token = 0
  watch(
    () => player.currentTrack?.cover,
    async (cover) => {
      const mine = ++token
      const p = cover ? await extractPalette(cover) : null
      if (mine !== token) return // a newer track superseded this extraction
      palette.value = p
      apply(p)
    },
    { immediate: true }
  )

  function setAmbient(v) {
    ambientEnabled.value = !!v
    localStorage.setItem("ambient", v ? "1" : "0")
  }

  return { palette, ambientEnabled, setAmbient }
})
