<template>
  <div
    v-if="store.menu"
    ref="menuEl"
    class="context-menu"
    role="menu"
    :style="position"
    @keydown="onKeydown"
    @contextmenu.prevent
  >
    <button v-for="item in store.menu.items" :key="item.key" type="button" role="menuitem" @click="run(item)">
      <component :is="item.icon" :size="16" aria-hidden="true" />
      <span>{{ item.label }}</span>
    </button>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useContextMenuStore } from "../store/contextMenu.js"

const store = useContextMenuStore()
const menuEl = ref(null)
const position = ref({})
let opener = null

watch(
  () => store.menu,
  async (menu) => {
    if (!menu) return
    opener = document.activeElement
    position.value = { left: `${menu.x}px`, top: `${menu.y}px` }
    await nextTick()
    const el = menuEl.value
    if (!el) return
    // flip back inside the window
    position.value = {
      left: `${Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 8))}px`,
      top: `${Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8))}px`,
    }
    el.querySelector("button")?.focus()
  }
)

function dismiss() {
  store.close()
  opener?.focus?.()
}

async function run(item) {
  dismiss()
  try {
    await item.run()
  } catch (err) {
    window.api.error?.(`context menu :: ${item.key} failed: ${err?.message || err}`)
  }
}

function onKeydown(event) {
  const buttons = [...menuEl.value.querySelectorAll("button")]
  const at = buttons.indexOf(document.activeElement)
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step) buttons[(at + step + buttons.length) % buttons.length].focus()
  else if (event.key === "Escape" || event.key === "Tab") dismiss()
  else return
  event.preventDefault()
  event.stopPropagation()
}

const onOutside = (event) => {
  if (store.menu && !menuEl.value?.contains(event.target)) store.close()
}
onMounted(() => {
  window.addEventListener("pointerdown", onOutside, true)
  window.addEventListener("wheel", onOutside, true)
  window.addEventListener("blur", store.close)
})
onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", onOutside, true)
  window.removeEventListener("wheel", onOutside, true)
  window.removeEventListener("blur", store.close)
})
</script>

<style scoped>
.context-menu {
  position: fixed;
  z-index: 2000;
  min-width: 200px;
  padding: var(--space-1);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: var(--shadow-float);
}

.context-menu button {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.context-menu button:hover,
.context-menu button:focus-visible {
  background: var(--surface-1);
  outline: none;
}
</style>
