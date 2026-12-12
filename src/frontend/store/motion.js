import { defineStore } from "pinia"
import { ref } from "vue"

export const useMotionStore = defineStore("motion", () => {
  const reduceMotion = ref(localStorage.getItem("reduceMotion") === "1")

  function applyDom(v) {
    if (v) document.documentElement.dataset.motion = "reduced"
    else delete document.documentElement.dataset.motion
  }

  function setReduceMotion(v) {
    reduceMotion.value = !!v
    localStorage.setItem("reduceMotion", v ? "1" : "0")
    applyDom(!!v)
  }

  applyDom(reduceMotion.value)

  return { reduceMotion, setReduceMotion }
})
