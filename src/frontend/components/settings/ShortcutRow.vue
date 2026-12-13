<template>
  <div class="shortcut-row">
    <span class="shortcut-name">{{ label }}</span>
    <button
      ref="keyEl"
      type="button"
      class="shortcut-key"
      :class="{ capturing, unassigned: !combo }"
      :aria-label="ariaLabel"
      @click="$emit('start')"
      @keydown="capturing && $emit('capture', $event)"
      @blur="capturing && $emit('cancel')"
    >
      {{ capturing ? t("settings.shortcuts.pressKey") : combo ? formatCombo(combo) : t("settings.shortcuts.unassigned") }}
    </button>
    <p v-if="conflict" class="shortcut-conflict" role="alert">
      {{ t("settings.shortcuts.conflict", { combo: formatCombo(conflict.combo), action: conflict.actionLabel }) }}
      <button type="button" class="link" @click="$emit('overwrite')">{{ t("settings.shortcuts.conflictOverwrite") }}</button>
      <button type="button" class="link muted" @click="$emit('dismiss')">{{ t("settings.shortcuts.conflictCancel") }}</button>
    </p>
  </div>
</template>

<script setup>
import { computed, ref, watch, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { formatCombo } from "../../utils/keyCombo.js"

const props = defineProps({
  label: { type: String, required: true },
  combo: { type: String, default: null },
  capturing: { type: Boolean, default: false },
  conflict: { type: Object, default: null }, // { combo, actionLabel }
})
defineEmits(["start", "capture", "cancel", "overwrite", "dismiss"])

const { t } = useI18n()
const keyEl = ref(null)

const ariaLabel = computed(() =>
  props.combo
    ? t("settings.shortcuts.keyAria", { action: props.label, combo: formatCombo(props.combo) })
    : t("settings.shortcuts.unassignedAria", { action: props.label }),
)

// Keep focus on the key button once capture starts, so the keydown handler receives keys.
watch(
  () => props.capturing,
  async (on) => {
    if (on) {
      await nextTick()
      keyEl.value?.focus()
    }
  },
)
</script>

<style scoped>
.shortcut-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--border-subtle);
}

.shortcut-row:last-child {
  border-bottom: none;
}

.shortcut-name {
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.shortcut-key {
  min-width: 96px;
  padding: var(--space-2) var(--space-3);
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  text-align: center;
  cursor: pointer;
  transition: box-shadow var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.shortcut-key:hover {
  box-shadow: inset 0 0 0 1px var(--text-secondary);
}

.shortcut-key:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.shortcut-key.unassigned {
  color: var(--text-tertiary);
}

.shortcut-key.capturing {
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.shortcut-conflict {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--font-size-xs);
  color: var(--danger);
}

.link {
  margin-left: var(--space-3);
  padding: 0;
  border: none;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  text-decoration: underline;
}

.link.muted {
  color: var(--text-secondary);
}
</style>
