<template>
  <div class="parallel">
    <div class="head">
      <span id="enh-parallel-label" class="label">{{ t("enhanceStudio.parallel") }}</span>
      <span class="hint">{{ t("enhanceStudio.parallelHint") }}</span>
    </div>
    <div class="tiles" role="radiogroup" aria-labelledby="enh-parallel-label" @keydown="onKey">
      <button
        v-for="n in levels"
        :key="n"
        ref="tileEls"
        type="button"
        role="radio"
        class="tile"
        :class="{ on: modelValue === n }"
        :aria-checked="modelValue === n ? 'true' : 'false'"
        :tabindex="modelValue === n ? 0 : -1"
        :data-level="n"
        @click="$emit('update:modelValue', n)"
      >
        <span class="lanes" aria-hidden="true">
          <span v-for="l in levels" :key="l" class="lane" :class="{ lit: l <= n }"></span>
        </span>
        <span class="name">{{ n }} · {{ t(`enhanceStudio.parallelLevels.${n}`) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref } from "vue"
import { useI18n } from "vue-i18n"

const props = defineProps({
  modelValue: { type: Number, default: 1 },
})
const emit = defineEmits(["update:modelValue"])
const { t } = useI18n()
const levels = [1, 2, 3, 4]
const tileEls = ref([])

function onKey(e) {
  const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const next = Math.min(4, Math.max(1, props.modelValue + dir))
  emit("update:modelValue", next)
  tileEls.value[next - 1]?.focus()
}
</script>

<style scoped>
.parallel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}
.label {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.hint {
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2);
}
.tile {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-height: 44px;
  padding: var(--space-3);
  background: transparent;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tile:hover {
  border-color: var(--border-strong);
}
.tile.on {
  border-color: var(--accent);
  background: var(--surface-2);
  color: var(--accent);
}
.tile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.lanes {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.lane {
  height: 6px;
  border-radius: var(--radius-full);
  background: var(--surface-3);
}
.lane.lit {
  background: var(--accent);
}
.tile:not(.on) .lane.lit {
  background: var(--text-tertiary);
}
.name {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
</style>
