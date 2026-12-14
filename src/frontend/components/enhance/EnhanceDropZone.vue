<template>
  <div
    class="drop-zone glass-card"
    style="--card-i: 1"
    :data-dragover="dragging ? '' : undefined"
    :data-disabled="disabled ? '' : undefined"
    role="group"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-label="t('enhanceStudio.dropTitle')"
  >
    <svg class="glyph" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </svg>
    <p class="title">{{ t("enhanceStudio.dropTitle") }}</p>
    <p class="hint">{{ t("enhanceStudio.dropHint") }}</p>
    <div class="actions">
      <BaseButton variant="primary" size="sm" :disabled="disabled" @click="$emit('pick')">
        {{ t("enhanceStudio.chooseFiles") }}
      </BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="disabled" @click="$emit('folder')">
        {{ t("enhanceStudio.addFolder") }}
      </BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="disabled" @click="$emit('library')">
        {{ t("enhanceStudio.fromLibrary") }}
      </BaseButton>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from "vue"
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"

const props = defineProps({
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(["files", "pick", "folder", "library"])
const { t } = useI18n()

const dragging = ref(false)
let depth = 0

const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files")

function onEnter(e) {
  if (!hasFiles(e)) return
  depth++
  if (!props.disabled) dragging.value = true
}
function onLeave(e) {
  if (!hasFiles(e)) return
  depth = Math.max(0, depth - 1)
  if (depth === 0) dragging.value = false
}
function onOver(e) {
  if (!hasFiles(e)) return
  e.preventDefault()
}
function onDrop(e) {
  if (!hasFiles(e)) return
  e.preventDefault()
  depth = 0
  dragging.value = false
  if (props.disabled) return
  const files = Array.from(e.dataTransfer.files ?? [])
  if (files.length) emit("files", files)
}

const handlers = { dragenter: onEnter, dragleave: onLeave, dragover: onOver, drop: onDrop }
onMounted(() => {
  for (const [k, fn] of Object.entries(handlers)) window.addEventListener(k, fn)
})
onBeforeUnmount(() => {
  for (const [k, fn] of Object.entries(handlers)) window.removeEventListener(k, fn)
})
</script>

<style scoped>
.drop-zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-8, 32px) var(--space-6, 24px);
  text-align: center;
  border-style: dashed;
  border-color: var(--border-strong);
  color: var(--text-secondary);
  outline: none;
  transition: background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}
.drop-zone:focus-visible {
  border-color: var(--accent);
  border-style: solid;
}
.drop-zone[data-dragover] {
  border-style: solid;
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, var(--surface-1));
}
.drop-zone[data-disabled] {
  opacity: 0.55;
  cursor: default;
}
.glyph {
  color: var(--text-tertiary, var(--text-secondary));
}
.title {
  margin: 0;
  color: var(--text-primary);
  font-weight: 600;
}
.hint {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
</style>
