<template>
  <div v-if="editor.isOpen" class="tag-overlay" @mousedown.self="editor.close()">
    <form
      ref="dialogEl"
      class="tag-dialog anim-rise"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-editor-title"
      @submit.prevent="save"
      @keydown.esc.stop="editor.close()"
    >
      <h2 id="tag-editor-title">{{ t("tagEditor.heading") }}</h2>
      <p class="tag-sub">
        {{ multi ? t("tagEditor.manySongs", { count: editor.tracks.length }) : editor.tracks[0].file_path }}
      </p>

      <div class="tag-fields">
        <label v-for="field in fields" :key="field.key" :class="{ wide: !field.number }">
          <span>{{ t(`tagEditor.${field.key}`) }}</span>
          <input
            v-model="form[field.key]"
            :name="field.key"
            :type="field.number ? 'number' : 'text'"
            :min="field.number ? 0 : undefined"
            :max="field.number ? 9999 : undefined"
            :placeholder="mixed.has(field.key) ? t('tagEditor.mixed') : ''"
            autocomplete="off"
          />
        </label>
      </div>
      <p class="tag-hint">{{ t("tagEditor.genreHint") }}</p>
      <p v-if="error" class="tag-error" role="alert">{{ error }}</p>

      <div class="tag-actions">
        <BaseButton variant="ghost" :disabled="editor.saving" @click="editor.close()">{{ t("common.cancel") }}</BaseButton>
        <BaseButton type="submit" variant="primary" :loading="editor.saving" :disabled="!Object.keys(changes).length">
          {{ t("common.save") }}
        </BaseButton>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import BaseButton from "./ui/BaseButton.vue"
import { useTagEditorStore } from "../store/tagEditor.js"

// column: where the row keeps it. shared: makes sense on several songs at once.
const FIELDS = [
  { key: "title", column: "title" },
  { key: "artist", column: "artist", shared: true },
  { key: "album", column: "album", shared: true },
  { key: "albumArtist", column: "album_artist", shared: true },
  { key: "genre", column: "genre", shared: true },
  { key: "year", column: "year", number: true, shared: true },
  { key: "trackNo", column: "track_no", number: true },
  { key: "discNo", column: "disc_no", number: true, shared: true },
]

const { t } = useI18n()
const editor = useTagEditorStore()

const multi = computed(() => editor.tracks.length > 1)
const fields = computed(() => FIELDS.filter((f) => !multi.value || f.shared))
const form = reactive({})
const initial = reactive({})
const mixed = ref(new Set())
const error = ref("")
const dialogEl = ref(null)

watch(
  () => editor.tracks,
  async (tracks) => {
    error.value = ""
    mixed.value = new Set()
    if (!tracks.length) return
    for (const { key, column } of FIELDS) {
      const values = new Set(tracks.map((x) => String(x[column] || "")))
      if (values.size > 1) mixed.value.add(key)
      form[key] = initial[key] = values.size > 1 ? "" : [...values][0]
    }
    await nextTick()
    dialogEl.value?.querySelector("input")?.focus()
  },
  { immediate: true }
)

// Only what the listener touched is written: the other tags stay as they are.
const changes = computed(() =>
  Object.fromEntries(
    fields.value.filter((f) => String(form[f.key] ?? "") !== initial[f.key]).map((f) => [f.key, String(form[f.key] ?? "")])
  )
)

async function save() {
  if (editor.saving || !Object.keys(changes.value).length) return
  error.value = ""
  try {
    const { updated, failed } = await editor.save({ ...changes.value })
    if (failed.length) {
      error.value = t("tagEditor.failed", { count: failed.length, reason: failed[0].error })
    } else {
      window.api.showToast?.(t("tagEditor.saved", { count: updated.length }, updated.length), "success")
    }
  } catch (err) {
    window.api.error?.(`TagEditor :: ${err?.message ?? err}`)
    error.value = t("tagEditor.failed", { count: editor.tracks.length, reason: err?.message ?? String(err) })
  }
}
</script>

<style scoped>
.tag-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--surface-0) 70%, transparent);
}

.tag-dialog {
  width: min(480px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow-y: auto;
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
}

.tag-dialog h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
  color: var(--text-primary);
}

.tag-sub,
.tag-hint {
  margin: var(--space-2) 0 var(--space-4);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.tag-fields {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-3);
}

.tag-fields label {
  display: grid;
  gap: 4px;
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.tag-fields label.wide {
  grid-column: 1 / -1;
}

.tag-fields input {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}

.tag-fields input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.tag-error {
  margin: 0 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--danger, #e5484d);
}

.tag-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
}
</style>
