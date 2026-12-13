<template>
  <div class="sort-controls">
    <div class="sort-dropdown">
      <button
        ref="fieldBtn"
        class="sort-btn"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="fieldOpen"
        :aria-label="t('trackList.sortBy', { column: t(`sort.${sortField}`) })"
        @click="toggleMenu('field', $event)"
        @keydown.esc="closeMenu('field')"
      >
        <ArrowUpDown :size="14" />
        <span>{{ t(`sort.${sortField}`) }}</span>
        <ChevronDown :size="14" />
      </button>
      <div v-if="fieldOpen" class="sort-menu" role="menu" @focusout="onMenuFocusOut($event, 'field')" @keydown="onMenuKey($event, 'field')">
        <button
          v-for="field in SORT_FIELDS"
          :key="field"
          type="button"
          role="menuitemradio"
          :aria-checked="field === sortField"
          class="sort-menu-item"
          :class="{ active: field === sortField }"
          @click="selectField(field)"
        >
          {{ t(`sort.${field}`) }}
        </button>
      </div>
    </div>

    <div class="sort-dropdown" :class="{ disabled: sortField === 'default' }">
      <button
        ref="directionBtn"
        class="sort-btn"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="directionOpen"
        :disabled="sortField === 'default'"
        @click="toggleMenu('direction', $event)"
        @keydown.esc="closeMenu('direction')"
      >
        <ArrowUpDown :size="14" />
        <span>{{ t(`sort.${sortDirection === 'desc' ? 'descending' : 'ascending'}`) }}</span>
        <ChevronDown :size="14" />
      </button>
      <div v-if="directionOpen" class="sort-menu" role="menu" @focusout="onMenuFocusOut($event, 'direction')" @keydown="onMenuKey($event, 'direction')">
        <button
          type="button"
          role="menuitemradio"
          :aria-checked="sortDirection === 'asc'"
          class="sort-menu-item"
          :class="{ active: sortDirection === 'asc' }"
          @click="selectDirection('asc')"
        >
          {{ t("sort.ascending") }}
        </button>
        <button
          type="button"
          role="menuitemradio"
          :aria-checked="sortDirection === 'desc'"
          class="sort-menu-item"
          :class="{ active: sortDirection === 'desc' }"
          @click="selectDirection('desc')"
        >
          {{ t("sort.descending") }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount } from "vue"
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
const fieldBtn = ref(null)
const directionBtn = ref(null)

const openOf = (which) => (which === "field" ? fieldOpen : directionOpen)
const triggerOf = (which) => (which === "field" ? fieldBtn : directionBtn)

// Closes a menu; returns focus to its trigger when the keyboard (or a pick) closed it.
function closeMenu(which, { refocus = true } = {}) {
  openOf(which).value = false
  if (refocus) triggerOf(which).value?.focus()
}

// Opening a menu moves focus into it (checked item first) so it works from the keyboard.
async function toggleMenu(which, event) {
  const open = openOf(which)
  if (open.value) return closeMenu(which, { refocus: false })
  open.value = true
  const host = event.currentTarget.parentElement
  await nextTick()
  const items = host.querySelectorAll("[role^='menuitem']")
  ;(host.querySelector("[aria-checked='true']") || items[0])?.focus()
}

function selectField(field) {
  emit("update:sortField", field)
  closeMenu("field")
}

function selectDirection(direction) {
  emit("update:sortDirection", direction)
  closeMenu("direction")
}

// Close when focus leaves the whole menu. Focus moving to the menu's own trigger is
// left to the trigger's click (which toggles), so it cannot close-then-reopen.
function onMenuFocusOut(event, which) {
  const next = event.relatedTarget
  if (event.currentTarget.contains(next) || next === triggerOf(which).value) return
  closeMenu(which, { refocus: false })
}

function onMenuKey(event, which) {
  const items = [...event.currentTarget.querySelectorAll("[role^='menuitem']")]
  const i = items.indexOf(document.activeElement)
  if (event.key === "ArrowDown") items[(i + 1) % items.length]?.focus()
  else if (event.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus()
  else if (event.key === "Home") items[0]?.focus()
  else if (event.key === "End") items[items.length - 1]?.focus()
  else if (event.key === "Escape") closeMenu(which)
  else return
  event.preventDefault()
}

// A click anywhere else (even when no element inside the menu holds focus) closes both menus.
function onOutsidePointer(event) {
  if (event.target.closest?.(".sort-dropdown")) return
  fieldOpen.value = false
  directionOpen.value = false
}

onMounted(() => document.addEventListener("pointerdown", onOutsidePointer))
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutsidePointer))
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

.sort-menu-item:focus-visible,
.sort-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.sort-menu-item {
  display: block;
  width: 100%;
  border: none;
  background: none;
  color: inherit;
  font-family: inherit;
  text-align: left;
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
