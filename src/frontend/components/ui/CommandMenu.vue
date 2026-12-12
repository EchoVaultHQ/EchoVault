<template>
  <Transition name="cmd">
    <div v-if="open" class="command-menu" role="listbox" :aria-label="title" @mousedown.prevent>
      <div class="cmd-label label-mono">
        {{ title }} <span class="sep">/</span> <span class="count">{{ items.length }}</span>
      </div>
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
        <span class="icon-chip"><component :is="item.icon" :size="15" /></span>
        <span class="cmd-text">{{ item.label }}</span>
        <kbd v-if="item.hint" class="kbd">{{ item.hint }}</kbd>
      </button>
      <div v-if="!items.length" class="cmd-empty">{{ empty }}</div>
      <div class="cmd-foot">{{ hint }}</div>
    </div>
  </Transition>
</template>

<script setup>
defineProps({
  open: { type: Boolean, default: false },
  items: { type: Array, default: () => [] }, // [{ id, label, icon, hint? }]
  active: { type: Number, default: 0 },
  title: { type: String, default: "" },
  empty: { type: String, default: "" },
  hint: { type: String, default: "" },
})
const emit = defineEmits(["run", "hover"])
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
  padding: var(--space-2);
  border-radius: var(--radius-lg);
  background: var(--surface-glass);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  transform-origin: top center;
}

.cmd-label {
  padding: var(--space-1) var(--space-2) var(--space-2);
}

.cmd-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 6px var(--space-2);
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

.cmd-item .icon-chip {
  width: 28px;
  height: 28px;
  --chip: var(--text-secondary);
}

.cmd-item.active .icon-chip {
  --chip: var(--accent);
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

.cmd-foot {
  margin-top: var(--space-1);
  padding: var(--space-2) var(--space-2) var(--space-1);
  border-top: 1px solid var(--border-subtle);
  font-family: var(--font-mono);
  font-size: 11px;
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
