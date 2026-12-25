<template>
  <Teleport to="body" :disabled="!teleport">
    <div class="dialog-overlay" @mousedown.self="emit('close')">
      <div
        ref="panel"
        v-bind="$attrs"
        class="dialog-panel anim-rise"
        :class="{ flush }"
        role="dialog"
        aria-modal="true"
        :aria-label="$slots.header ? title : undefined"
        :aria-labelledby="$slots.header ? undefined : titleId"
        @keydown.esc.prevent.stop="emit('close')"
        @keydown.tab="onTab"
      >
        <slot name="header">
          <h2 :id="titleId" class="dialog-title">{{ title }}</h2>
        </slot>
        <slot />
        <div v-if="$slots.actions" class="dialog-actions"><slot name="actions" /></div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, ref, useId } from "vue"

// Rendered means open: callers mount it with v-if.
defineOptions({ inheritAttrs: false })
defineProps({
  title: { type: String, required: true },
  teleport: { type: Boolean, default: false },
  flush: { type: Boolean, default: false }, // the caller pads its own full-width sections
})
const emit = defineEmits(["close"])

const titleId = `dialog-title-${useId()}`
const panel = ref(null)

const returnTo = document.activeElement
onBeforeUnmount(() => returnTo?.focus?.())

// Tab stays inside.
function onTab(e) {
  const items = [...panel.value.querySelectorAll('input, select, textarea, button:not(:disabled), [tabindex="0"]')]
  if (!items.length) return
  const edge = e.shiftKey ? items[0] : items[items.length - 1]
  if (document.activeElement === edge) {
    e.preventDefault()
    items[e.shiftKey ? items.length - 1 : 0].focus()
  }
}
</script>

<style scoped>
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.55);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
}

/* :where keeps the defaults weak so a caller's class can widen or unpad the panel */
:where(.dialog-panel) {
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-5);
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl);
  background: var(--surface-2);
  box-shadow: var(--elev-3);
  color: var(--text-primary);
}

.dialog-panel.flush {
  gap: 0;
  padding: 0 0 var(--space-3);
}

.flush .dialog-actions {
  padding: 0 var(--space-4);
}

.dialog-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
</style>
