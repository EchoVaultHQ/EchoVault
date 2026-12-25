<template>
  <div class="ui-select" :class="[$attrs.class, { open, disabled }]" :style="$attrs.style">
    <button
      ref="trigger"
      type="button"
      class="select-trigger"
      :class="{ pill }"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="open && active >= 0 ? optionId(active) : undefined"
      :aria-label="ariaLabel || undefined"
      :disabled="disabled"
      v-bind="triggerAttrs"
      @click="toggle"
      @keydown="onKeydown"
    >
      <span class="select-value">{{ currentLabel }}</span>
      <ChevronDown class="select-chevron" :size="16" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <ul
        v-if="open"
        :id="listId"
        ref="listEl"
        class="select-menu"
        role="listbox"
        :aria-label="ariaLabel || undefined"
        :style="menuStyle"
        tabindex="-1"
        @mousedown.prevent
      >
        <li
          v-for="(opt, i) in options"
          :id="optionId(i)"
          :key="String(opt.value)"
          class="select-option"
          :class="{ selected: isSelected(opt), active: i === active, disabled: opt.disabled }"
          role="option"
          :aria-selected="isSelected(opt) ? 'true' : 'false'"
          :aria-disabled="opt.disabled ? 'true' : undefined"
          @mousemove="!opt.disabled && (active = i)"
          @click="choose(opt)"
        >
          <span class="option-label">{{ opt.label }}</span>
          <Check v-if="isSelected(opt)" class="option-check" :size="16" aria-hidden="true" />
        </li>
      </ul>
    </Teleport>
  </div>
</template>

<script>
export default { inheritAttrs: false }
</script>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useAttrs, watch } from "vue"
import { Check, ChevronDown } from "@lucide/vue"

const props = defineProps({
  modelValue: { type: [String, Number, null], default: null },
  // [{ value, label, disabled? }]
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: "" },
  placeholder: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
  // fully rounded trigger, for toolbar controls
  pill: { type: Boolean, default: false },
})
const emit = defineEmits(["update:modelValue", "change"])
const attrs = useAttrs()

// id, data-* and other attributes land on the trigger button; class/style on the wrapper
const triggerAttrs = computed(() => {
  const { class: _c, style: _s, ...rest } = attrs
  return rest
})

const listId = `ui-select-${Math.random().toString(36).slice(2, 9)}`
const optionId = (i) => `${listId}-o${i}`

const open = ref(false)
const active = ref(-1)
const trigger = ref(null)
const listEl = ref(null)
const menuStyle = ref({})

const isSelected = (opt) => String(opt.value) === String(props.modelValue ?? "")
const selectedIndex = computed(() => props.options.findIndex(isSelected))
const currentLabel = computed(() => props.options[selectedIndex.value]?.label ?? props.placeholder)

const enabledIndexes = () => props.options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)

function place() {
  const el = trigger.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const height = Math.min(props.options.length * 38 + 12, 320)
  const below = window.innerHeight - r.bottom
  const flip = below < height + 12 && r.top > below
  menuStyle.value = {
    left: `${Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8))}px`,
    minWidth: `${Math.max(r.width, 180)}px`,
    ...(flip
      ? { bottom: `${window.innerHeight - r.top + 6}px`, maxHeight: `${r.top - 14}px` }
      : { top: `${r.bottom + 6}px`, maxHeight: `${below - 14}px` }),
  }
}

async function openMenu() {
  if (props.disabled || open.value) return
  place()
  open.value = true
  active.value = selectedIndex.value >= 0 ? selectedIndex.value : (enabledIndexes()[0] ?? -1)
  await nextTick()
  listEl.value?.querySelector(".active")?.scrollIntoView?.({ block: "nearest" })
}

function closeMenu({ refocus = true } = {}) {
  if (!open.value) return
  open.value = false
  if (refocus) trigger.value?.focus()
}

function toggle() {
  if (open.value) closeMenu()
  else openMenu()
}

function choose(opt) {
  if (opt.disabled) return
  closeMenu()
  if (!isSelected(opt)) {
    emit("update:modelValue", opt.value)
    emit("change", opt.value)
  }
}

function move(delta) {
  const idx = enabledIndexes()
  if (!idx.length) return
  const at = idx.indexOf(active.value)
  active.value = idx[(at + delta + idx.length) % idx.length]
  nextTick(() => listEl.value?.querySelector(".active")?.scrollIntoView?.({ block: "nearest" }))
}

let typed = ""
let typedTimer = null
function typeahead(char) {
  clearTimeout(typedTimer)
  typed += char.toLowerCase()
  typedTimer = setTimeout(() => (typed = ""), 600)
  const from = Math.max(0, active.value)
  const ordered = [...props.options.keys()].slice(from + 1).concat([...props.options.keys()].slice(0, from + 1))
  const hit = ordered.find((i) => !props.options[i].disabled && String(props.options[i].label).toLowerCase().startsWith(typed))
  if (hit != null) {
    if (!open.value) openMenu()
    active.value = hit
  }
}

function onKeydown(e) {
  if (e.key === "Tab") {
    closeMenu({ refocus: false })
    return
  }
  if (!open.value) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault()
      openMenu()
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key)
    return
  }
  switch (e.key) {
    case "ArrowDown":
      e.preventDefault()
      move(1)
      break
    case "ArrowUp":
      e.preventDefault()
      move(-1)
      break
    case "Home":
      e.preventDefault()
      active.value = enabledIndexes()[0] ?? -1
      break
    case "End":
      e.preventDefault()
      active.value = enabledIndexes().at(-1) ?? -1
      break
    case "Enter":
    case " ":
      e.preventDefault()
      if (active.value >= 0) choose(props.options[active.value])
      break
    case "Escape":
      e.preventDefault()
      e.stopPropagation()
      closeMenu()
      break
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key)
  }
}

function onOutside(e) {
  if (listEl.value?.contains(e.target) || trigger.value?.contains(e.target)) return
  closeMenu({ refocus: false })
}
const onScroll = (e) => {
  if (!listEl.value?.contains(e.target)) closeMenu({ refocus: false })
}

watch(open, (isOpen) => {
  const method = isOpen ? "addEventListener" : "removeEventListener"
  document[method]("mousedown", onOutside)
  window[method]("scroll", onScroll, true)
  window[method]("resize", onScroll)
})

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onOutside)
  window.removeEventListener("scroll", onScroll, true)
  window.removeEventListener("resize", onScroll)
  clearTimeout(typedTimer)
})
</script>

<style scoped>
.ui-select {
  position: relative;
  display: inline-block;
  min-width: 0;
}

.select-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  width: 100%;
  min-height: var(--control-md);
  padding: 0 var(--space-3);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.select-trigger.pill {
  border-radius: var(--radius-full);
  padding: 0 var(--space-4);
}

.select-trigger:hover:not(:disabled) {
  border-color: var(--text-tertiary);
}

.select-trigger:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.select-trigger:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.select-chevron {
  flex: none;
  color: var(--text-secondary);
  transition: transform var(--dur-fast) var(--ease-out);
}

.ui-select.open .select-chevron {
  transform: rotate(180deg);
}

.select-menu {
  position: fixed;
  z-index: var(--z-overlay, 1000);
  margin: 0;
  padding: var(--space-1);
  list-style: none;
  overflow-y: auto;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
  outline: none;
}

.select-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--control-md);
  padding: 0 var(--space-3);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.select-option.active {
  background: var(--surface-2);
}

.select-option.selected {
  color: var(--accent);
  font-weight: 600;
}

.select-option.disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.option-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-check {
  flex: none;
}

@media (prefers-reduced-motion: reduce) {
  .select-chevron { transition: none; }
}
:root[data-motion="reduced"] .select-chevron { transition: none; }
</style>
