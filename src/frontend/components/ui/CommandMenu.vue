<template>
  <Transition name="cmd">
    <div v-if="open" ref="menu" class="command-menu" role="listbox" :aria-label="title" @mousedown.prevent>
      <button
        v-for="(item, i) in items"
        :key="item.id"
        class="cmd-item"
        :class="{ active: i === active }"
        :style="{ '--i': i }"
        role="option"
        :aria-selected="i === active"
        @mouseenter="emit('hover', i)"
        @click="emit('run', item)"
      >
        <component :is="item.icon" class="cmd-icon" :size="16" aria-hidden="true" />
        <span class="cmd-text">{{ item.label }}</span>
        <kbd v-if="item.hint" class="kbd">{{ item.hint }}</kbd>
      </button>
      <div v-if="!items.length" class="cmd-empty">{{ empty }}</div>
    </div>
  </Transition>
</template>

<script setup>
import { nextTick, ref, watch } from "vue"

const props = defineProps({
  open: { type: Boolean, default: false },
  items: { type: Array, default: () => [] }, // [{ id, label, icon, hint? }]
  active: { type: Number, default: 0 },
  title: { type: String, default: "" },
  empty: { type: String, default: "" },
})
const emit = defineEmits(["run", "hover"])

// The list scrolls when long: keep the keyboard highlight in view.
const menu = ref(null)
watch(
  () => props.active,
  async () => {
    await nextTick()
    menu.value?.querySelector(".cmd-item.active")?.scrollIntoView?.({ block: "nearest" })
  }
)
</script>

<style scoped>
.command-menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  z-index: var(--z-overlay);
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: min(420px, 60vh);
  overflow-y: auto;
  padding: var(--space-1);
  border-radius: var(--radius-lg);
  background: var(--surface-glass);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  transform-origin: top center;
}

.cmd-item {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--space-3);
  height: 32px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  text-align: left;
  cursor: pointer;
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 18ms);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.cmd-item.active {
  background: var(--surface-3);
  color: var(--text-primary);
}

.cmd-icon {
  flex: none;
}

.cmd-item.active .cmd-icon {
  color: var(--accent);
}

.cmd-text {
  flex: 1;
  font-size: var(--font-size-sm);
  font-weight: 500;
}

.cmd-empty {
  padding: var(--space-3);
  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--text-tertiary);
}

.cmd-enter-active,
.cmd-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.cmd-enter-from,
.cmd-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}
</style>
