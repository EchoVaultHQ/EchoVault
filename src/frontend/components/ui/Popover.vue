<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="popover anim-rise"
      :class="`placement-${placement}`"
      :style="position"
      role="dialog"
    >
      <slot />
    </div>
  </Teleport>
</template>

<script setup>
import { ref, watch, onBeforeUnmount, nextTick } from "vue"

const props = defineProps({
  open: { type: Boolean, default: false },
  anchor: { type: Object, default: null }, // HTMLElement
  placement: { type: String, default: "top" }, // top | bottom
})
const emit = defineEmits(["update:open"])

const panel = ref(null)
const position = ref({})

function reposition() {
  const rect = props.anchor?.getBoundingClientRect?.()
  if (!rect) return
  position.value = {
    left: `${rect.left + rect.width / 2}px`,
    ...(props.placement === "top"
      ? { bottom: `${window.innerHeight - rect.top + 8}px` }
      : { top: `${rect.bottom + 8}px` }),
  }
}

function onKey(e) {
  if (e.key === "Escape") emit("update:open", false)
}

function onOutside(e) {
  if (panel.value?.contains(e.target) || props.anchor?.contains?.(e.target)) return
  emit("update:open", false)
}

function listen() {
  document.addEventListener("keydown", onKey)
  document.addEventListener("mousedown", onOutside)
}

function unlisten() {
  document.removeEventListener("keydown", onKey)
  document.removeEventListener("mousedown", onOutside)
}

watch(
  () => props.open,
  async (isOpen, wasOpen) => {
    if (isOpen) {
      listen()
      await nextTick()
      reposition()
    } else {
      unlisten()
      if (wasOpen) props.anchor?.focus?.()
    }
  },
  { immediate: true }
)

onBeforeUnmount(unlisten)
</script>

<style scoped>
.popover {
  position: fixed;
  z-index: var(--z-overlay);
  transform: translateX(-50%);
  min-width: 220px;
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  border: 1px solid var(--border-strong);
  box-shadow: var(--elev-3);
  color: var(--text-primary);
}
</style>
