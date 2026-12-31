import { defineStore } from "pinia"
import { shallowRef } from "vue"

// The one right-click menu, drawn by ContextMenu.vue.
export const useContextMenuStore = defineStore("contextMenu", () => {
  const menu = shallowRef(null) // { x, y, items: [{ key, label, icon, run }] }
  const open = (event, items) => {
    event.preventDefault()
    menu.value = items.length ? { x: event.clientX, y: event.clientY, items } : null
  }
  const close = () => (menu.value = null)
  return { menu, open, close }
})
