<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="popover anim-rise"
      :class="[`placement-${placement}`, { narrow }]"
      :style="position"
      role="dialog"
    >
      <slot />
    </div>
  </Teleport>
</template>

<script setup>
import { ref, watch, onBeforeUnmount, nextTick } from "vue"
import { clampCenter } from "../../utils/popoverPosition.js"

const props = defineProps({
  open: { type: Boolean, default: false },
  anchor: { type: Object, default: null }, // HTMLElement
  placement: { type: String, default: "top" }, // top | bottom
  narrow: { type: Boolean, default: false }, // shrink-wrap instead of the 240px minimum
})
const emit = defineEmits(["update:open"])

const panel = ref(null)
const position = ref({})

function reposition() {
  const rect = props.anchor?.getBoundingClientRect?.()
  if (!rect) return
  const width = panel.value?.offsetWidth || 0
  position.value = {
    // left edge, not centre: the rise animation owns `transform`, so we can't centre with translateX
    left: `${clampCenter(rect.left + rect.width / 2, width, window.innerWidth) - width / 2}px`,
    ...(props.placement === "top"
      ? { bottom: `${window.innerHeight - rect.top + 8}px` }
      : { top: `${rect.bottom + 8}px` }),
  }
}

function onKey(e) {
  if (e.key !== "Escape") return
  e.preventDefault() // used up: the layer underneath must not close too
  emit("update:open", false)
}

function onOutside(e) {
  if (panel.value?.contains(e.target) || props.anchor?.contains?.(e.target)) return
  emit("update:open", false)
}

function listen() {
  document.addEventListener("keydown", onKey)
  document.addEventListener("mousedown", onOutside)
  window.addEventListener("resize", reposition)
}

function unlisten() {
  document.removeEventListener("keydown", onKey)
  document.removeEventListener("mousedown", onOutside)
  window.removeEventListener("resize", reposition)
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
  min-width: 240px;
  max-width: calc(100vw - 16px);
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-2) 88%, transparent);
  -webkit-backdrop-filter: blur(18px) saturate(1.3);
  backdrop-filter: blur(18px) saturate(1.3);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--elev-3), inset 0 1px 0 color-mix(in srgb, var(--text-primary) 6%, transparent);
  color: var(--text-primary);
}

.popover.narrow {
  min-width: 0;
  width: max-content;
  padding: var(--space-2);
}
</style>
