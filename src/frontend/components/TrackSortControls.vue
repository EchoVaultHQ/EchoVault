<template>
  <div class="sort-controls">
    <div class="sort-dropdown">
      <button class="sort-btn" @click="fieldOpen = !fieldOpen" @blur="onFieldBlur">
        <ArrowUpDown :size="14" />
        <span>{{ t(`sort.${sortField}`) }}</span>
        <ChevronDown :size="14" />
      </button>
      <div v-if="fieldOpen" class="sort-menu">
        <div
          v-for="field in SORT_FIELDS"
          :key="field"
          class="sort-menu-item"
          :class="{ active: field === sortField }"
          @mousedown.prevent="selectField(field)"
        >
          {{ t(`sort.${field}`) }}
        </div>
      </div>
    </div>

    <div class="sort-dropdown" :class="{ disabled: sortField === 'default' }">
      <button
        class="sort-btn"
        :disabled="sortField === 'default'"
        @click="directionOpen = !directionOpen"
        @blur="onDirectionBlur"
      >
        <ArrowUpDown :size="14" />
        <span>{{ t(`sort.${sortDirection === 'desc' ? 'descending' : 'ascending'}`) }}</span>
        <ChevronDown :size="14" />
      </button>
      <div v-if="directionOpen" class="sort-menu">
        <div
          class="sort-menu-item"
          :class="{ active: sortDirection === 'asc' }"
          @mousedown.prevent="selectDirection('asc')"
        >
          {{ t("sort.ascending") }}
        </div>
        <div
          class="sort-menu-item"
          :class="{ active: sortDirection === 'desc' }"
          @mousedown.prevent="selectDirection('desc')"
        >
          {{ t("sort.descending") }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from "vue"
import { useI18n } from "vue-i18n"
import { ArrowUpDown, ChevronDown } from "@lucide/vue"
import { SORT_FIELDS } from "../utils/useTrackSort.js"

const { t } = useI18n()

defineProps({
  sortField: { type: String, required: true },
  sortDirection: { type: String, required: true },
})
const emit = defineEmits(["update:sortField", "update:sortDirection"])

const fieldOpen = ref(false)
const directionOpen = ref(false)

function selectField(field) {
  emit("update:sortField", field)
  fieldOpen.value = false
}

function selectDirection(direction) {
  emit("update:sortDirection", direction)
  directionOpen.value = false
}

function onFieldBlur() {
  setTimeout(() => (fieldOpen.value = false), 0)
}

function onDirectionBlur() {
  setTimeout(() => (directionOpen.value = false), 0)
}
</script>

<style scoped>
.sort-controls {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-end;
  margin-bottom: var(--space-3);
}

.sort-dropdown {
  position: relative;
}

.sort-dropdown.disabled {
  opacity: 0.5;
}

.sort-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--surface-1);
  color: var(--text-secondary);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  border-radius: var(--radius-full);
  padding: 6px 14px;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.sort-btn:disabled {
  cursor: not-allowed;
}

.sort-btn:hover:not(:disabled) {
  background: var(--surface-2);
  color: var(--text-primary);
}

.sort-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  min-width: 160px;
  background: var(--surface-glass);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
  padding: 6px;
  z-index: 20;
  transform-origin: top right;
  animation: rise-in var(--dur-fast) var(--ease-out);
}

.sort-menu-item {
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.sort-menu-item:hover {
  background: var(--surface-3);
}

.sort-menu-item.active {
  color: var(--accent);
  font-weight: 600;
}
</style>
