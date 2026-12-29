<template>
  <div class="tabs" :class="variant" role="tablist" :style="indicatorStyle">
    <button
      v-for="item in items"
      :key="item.id"
      ref="tabEls"
      class="tab"
      role="tab"
      :aria-selected="item.id === modelValue ? 'true' : 'false'"
      :tabindex="item.id === modelValue ? 0 : -1"
      @click="$emit('update:modelValue', item.id)"
      @keydown="onKey($event, item.id)"
    >
      {{ item.label }}
    </button>
    <span class="indicator" aria-hidden="true"></span>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue"

const props = defineProps({
  modelValue: { type: String, required: true },
  items: { type: Array, required: true }, // [{ id, label }]
  variant: { type: String, default: "pill" }, // "underline" for a second row under other tabs
})
const emit = defineEmits(["update:modelValue"])

const tabEls = ref([])
const metrics = ref({ x: 0, w: 0 })

function measure() {
  const idx = props.items.findIndex((i) => i.id === props.modelValue)
  const el = tabEls.value[idx]
  if (el) metrics.value = { x: el.offsetLeft, w: el.offsetWidth }
}

const indicatorStyle = computed(() => ({
  "--ind-x": `${metrics.value.x}px`,
  "--ind-w": `${metrics.value.w}px`,
}))

onMounted(measure)
watch(() => [props.modelValue, props.items], () => nextTick(measure), { deep: true })

function onKey(e, id) {
  const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const idx = props.items.findIndex((i) => i.id === id)
  const next = props.items[(idx + dir + props.items.length) % props.items.length]
  emit("update:modelValue", next.id)
  nextTick(() => tabEls.value[props.items.indexOf(next)]?.focus())
}
</script>

<style scoped>
.tabs {
  position: relative;
  display: inline-flex;
  gap: var(--space-1);
  padding: var(--space-1);
  border-radius: var(--radius-full);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.tab {
  position: relative;
  z-index: 1;
  padding: 6px 14px;
  border-radius: var(--radius-full);
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out);
}

.tab[aria-selected="true"] {
  color: var(--text-primary);
}

.indicator {
  position: absolute;
  left: 0;
  top: var(--space-1);
  bottom: var(--space-1);
  width: var(--ind-w);
  border-radius: var(--radius-full);
  background: var(--surface-3);
  box-shadow: var(--shadow-raised);
  transform: translateX(var(--ind-x));
  transition: transform var(--dur-base) var(--ease-spring), width var(--dur-base) var(--ease-spring);
}

.tabs.underline {
  gap: var(--space-4);
  padding: 0;
  border-radius: 0;
  background: none;
  box-shadow: none;
}

.underline .tab {
  padding-inline: 0;
}

.underline .indicator {
  top: auto;
  bottom: 0;
  height: 2px;
  background: var(--text-primary);
  box-shadow: none;
}
</style>
