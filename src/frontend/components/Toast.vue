<template>
  <div class="toast-region" aria-live="polite">
    <Transition name="toast">
      <div
        v-if="visible"
        :key="serial"
        :class="['toast', type]"
        role="status"
        @click="dismiss"
      >
        <span class="toast-icon"><component :is="icon" :size="16" /></span>
        <span class="toast-message">{{ message }}</span>
        <button v-if="action" class="toast-action" type="button" @click.stop="runAction">{{ action.label }}</button>
        <span class="toast-timer" :style="{ animationDuration: DURATION + 'ms' }" aria-hidden="true"></span>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import { CircleCheck, CircleAlert, Info } from "@lucide/vue"

const DURATION = 4000
const visible = ref(false)
const message = ref("")
const type = ref("info")
const action = ref(null) // optional { label, handler } shown as a button, e.g. Undo
const serial = ref(0) // re-keys the toast so the timer bar restarts for each message
let timer = null

const icon = computed(() => (type.value === "success" ? CircleCheck : type.value === "error" ? CircleAlert : Info))

function dismiss() {
  clearTimeout(timer)
  visible.value = false
}

function runAction() {
  const a = action.value
  dismiss()
  a?.handler?.()
}

function onShow(e) {
  message.value = e.detail.message
  action.value = e.detail.action || null
  type.value = e.detail.type || "info"
  serial.value++
  visible.value = true
  // a newer toast must not be hidden by the previous one's timer
  clearTimeout(timer)
  timer = setTimeout(() => (visible.value = false), DURATION)
}

onMounted(() => document.addEventListener("show-toast", onShow))
onBeforeUnmount(() => {
  document.removeEventListener("show-toast", onShow)
  clearTimeout(timer)
})
</script>

<style scoped>
/* Toast: a small glass card with a tinted icon chip and a draining hairline */
.toast-region {
  position: fixed;
  right: var(--space-5);
  bottom: 100px;
  z-index: var(--z-toast);
  pointer-events: none;
}

.toast {
  --tone: var(--text-secondary);
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  max-width: 360px;
  padding: 10px 16px 10px 10px;
  border-radius: var(--radius-lg);
  background: var(--surface-glass);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  overflow: hidden;
  cursor: pointer;
  pointer-events: auto;
}

.toast.success { --tone: var(--success); }
.toast.error { --tone: var(--danger); }

.toast-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--tone) 14%, var(--surface-0));
  color: var(--tone);
}

.toast-action {
  flex: none;
  padding: 4px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--text-primary);
  font-size: var(--font-size-xs);
  font-weight: 600;
  cursor: pointer;
}

.toast-action:hover {
  background: var(--surface-3);
}

.toast-message {
  line-height: 1.35;
  overflow-wrap: anywhere;
}

/* draining hairline along the bottom edge (transform only) */
.toast-timer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--tone);
  opacity: 0.6;
  transform-origin: left center;
  animation: toast-drain linear forwards;
}

@keyframes toast-drain {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}

.toast-enter-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-slow) var(--ease-spring);
}

.toast-leave-active {
  transition: opacity var(--dur-fast) var(--ease-in-out), transform var(--dur-base) var(--ease-in-out);
}

.toast-enter-from {
  opacity: 0;
  transform: translateY(16px) scale(0.96);
}

.toast-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .toast-timer { animation: none; }
}
</style>
