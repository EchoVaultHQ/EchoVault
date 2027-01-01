<template>
  <Teleport to="body">
    <div v-if="open" class="prompt-overlay" @mousedown.self="$emit('cancel')">
      <div
        ref="dialogEl"
        class="prompt-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        :aria-describedby="message ? bodyId : undefined"
        @keydown="onKey"
      >
        <h2 :id="titleId" class="prompt-title">{{ title }}</h2>
        <p v-if="message" :id="bodyId" class="prompt-body">{{ message }}</p>
        <slot />
        <form @submit.prevent="submit">
          <input
            v-if="label"
            ref="inputEl"
            v-model="value"
            class="prompt-input"
            type="text"
            maxlength="80"
            autocomplete="off"
            :aria-label="label"
            :placeholder="label"
          />
          <fieldset v-if="choices.length" class="prompt-choices">
            <legend>{{ choiceLabel }}</legend>
            <label v-for="c in choices" :key="c.value">
              <input v-model="choice" type="radio" :value="c.value" />{{ c.label }}
            </label>
          </fieldset>
          <div class="prompt-actions">
            <BaseButton v-if="cancelLabel" variant="ghost" @click="$emit('cancel')">{{ cancelLabel }}</BaseButton>
            <BaseButton type="submit" :variant="danger ? 'danger' : 'primary'" :disabled="!!label && !value.trim()">
              {{ confirmLabel }}
            </BaseButton>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { nextTick, ref, useId, watch } from "vue"
import BaseButton from "./BaseButton.vue"

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  message: { type: String, default: "" },
  label: { type: String, default: "" }, // when set, shows a text field with this label
  initial: { type: String, default: "" },
  confirmLabel: { type: String, required: true },
  cancelLabel: { type: String, default: "" },
  danger: { type: Boolean, default: false },
  choices: { type: Array, default: () => [] }, // [{ value, label }]; the first is preselected
  choiceLabel: { type: String, default: "" },
})
const emit = defineEmits(["confirm", "cancel"])

const id = useId()
const titleId = `prompt-title-${id}`
const bodyId = `prompt-body-${id}`
const value = ref("")
const choice = ref(null)
const dialogEl = ref(null)
const inputEl = ref(null)
let returnTo = null

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      returnTo = document.activeElement
      value.value = props.initial
      choice.value = props.choices[0]?.value ?? null
      await nextTick()
      const target = inputEl.value || dialogEl.value?.querySelector("button:last-of-type")
      target?.focus()
      inputEl.value?.select()
    } else {
      returnTo?.focus?.()
      returnTo = null
    }
  },
  { immediate: true },
)

function submit() {
  if (props.label && !value.value.trim()) return
  props.choices.length ? emit("confirm", props.label ? value.value.trim() : undefined, choice.value) : emit("confirm", props.label ? value.value.trim() : undefined)
}

// Escape cancels; Tab stays inside the dialog.
function onKey(e) {
  if (e.key === "Escape") {
    e.preventDefault()
    emit("cancel")
    return
  }
  if (e.key !== "Tab") return
  const focusable = [...dialogEl.value.querySelectorAll("input, button:not(:disabled)")]
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
</script>

<style scoped>
.prompt-overlay {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--surface-0) 70%, transparent);
}

.prompt-dialog {
  width: min(420px, calc(100vw - 32px));
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
}

.prompt-title {
  margin: 0 0 var(--space-2);
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
  color: var(--text-primary);
}

.prompt-body {
  margin: 0 0 var(--space-4);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.prompt-input {
  display: block;
  width: 100%;
  margin: var(--space-3) 0 var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.prompt-input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.prompt-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
}

.prompt-choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  margin: var(--space-3) 0 0;
  padding: 0;
  border: 0;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.prompt-choices legend {
  margin-bottom: var(--space-2);
  color: var(--text-secondary);
}

.prompt-choices label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  accent-color: var(--accent);
}
</style>
