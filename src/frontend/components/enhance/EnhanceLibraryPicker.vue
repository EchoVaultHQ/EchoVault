<template>
  <div class="lib-overlay" @mousedown.self="$emit('close')">
    <div
      class="lib-picker anim-rise"
      role="dialog"
      aria-modal="true"
      :aria-label="t('enhanceStudio.libraryTitle')"
      @keydown.esc.stop="$emit('close')"
    >
      <header class="lib-head">
        <h2 class="lib-title">{{ t("enhanceStudio.libraryTitle") }}</h2>
      </header>

      <label class="lib-search">
        <Search :size="16" aria-hidden="true" />
        <input
          ref="searchEl"
          v-model="query"
          type="text"
          :placeholder="t('enhanceStudio.librarySearch')"
          autocomplete="off"
        />
      </label>

      <ul class="lib-list" role="listbox" aria-multiselectable="true">
        <li
          v-for="row in visible"
          :key="row.track.id"
          class="lib-row"
          :class="{ on: selected.has(row.track.id), off: !row.ok }"
          role="option"
          :data-track="row.track.id"
          :aria-selected="selected.has(row.track.id) ? 'true' : 'false'"
          :aria-checked="selected.has(row.track.id) ? 'true' : 'false'"
          :aria-disabled="row.ok ? undefined : 'true'"
          :title="row.reasonText || undefined"
          :tabindex="row.ok ? 0 : -1"
          @click="toggle(row)"
          @keydown.enter.prevent="toggle(row)"
          @keydown.space.prevent="toggle(row)"
        >
          <span class="lib-check" aria-hidden="true"><Check :size="14" /></span>
          <span class="lib-text">
            <span class="lib-name">{{ row.track.title }}</span>
            <span class="lib-sub">{{ row.reasonText || row.track.artist }}</span>
          </span>
        </li>
        <li v-if="loading" class="lib-empty" data-testid="loading">{{ t("enhanceStudio.libraryLoading") }}</li>
        <li v-else-if="loadError" class="lib-empty" role="alert" data-testid="load-error">{{ t("enhanceStudio.libraryError") }}</li>
        <li v-else-if="!visible.length" class="lib-empty">{{ t("enhanceStudio.libraryEmpty") }}</li>
      </ul>

      <footer class="lib-foot">
        <BaseButton variant="ghost" size="sm" @click="$emit('close')">{{ t("common.cancel") }}</BaseButton>
        <BaseButton
          variant="primary"
          size="sm"
          data-action="confirm"
          :disabled="!selected.size"
          @click="confirm"
        >
          {{ selected.size ? t("enhanceStudio.libraryAdd", { count: selected.size }) : t("enhanceStudio.libraryNone") }}
        </BaseButton>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { Search, Check } from "@lucide/vue"
import BaseButton from "../ui/BaseButton.vue"
import { useEnhanceQueueStore } from "../../store/enhanceQueue.js"
import { getEnhanceEligibility } from "../../../shared/enhanceEligibility.js"

const emit = defineEmits(["close"])
const { t } = useI18n()
const store = useEnhanceQueueStore()

const REASON_KEYS = {
  lossless: "lossless",
  "unsupported-format": "unsupportedFormat",
  "already-enhanced": "alreadyEnhanced",
  busy: "busy",
  platform: "platform",
}

const tracks = ref([])
const query = ref("")
const selected = ref(new Set())
const searchEl = ref(null)
const loading = ref(true)
const loadError = ref(false)

const rows = computed(() =>
  tracks.value.map((track) => {
    const el = getEnhanceEligibility(track, { platformSupported: store.engine.supported !== false })
    return {
      track,
      ok: el.ok,
      reasonText: el.ok ? "" : t(`enhance.disabled.${REASON_KEYS[el.reason] ?? "unsupportedFormat"}`),
    }
  }),
)

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return rows.value
  return rows.value.filter(({ track }) =>
    `${track.title ?? ""} ${track.artist ?? ""}`.toLowerCase().includes(q),
  )
})

function toggle(row) {
  if (!row.ok) return
  const next = new Set(selected.value)
  if (next.has(row.track.id)) next.delete(row.track.id)
  else next.add(row.track.id)
  selected.value = next
}

async function confirm() {
  const ids = rows.value.filter((r) => r.ok && selected.value.has(r.track.id)).map((r) => r.track.id)
  if (!ids.length) return
  await store.addLibraryTracks(ids)
  emit("close")
}

onMounted(async () => {
  try {
    tracks.value = (await window.api.getTracks()) ?? []
  } catch (err) {
    loadError.value = true
    window.api.error?.(`EnhanceLibraryPicker :: ${err?.message || err}`)
  } finally {
    loading.value = false
  }
  searchEl.value?.focus()
})
</script>

<style scoped>
.lib-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.55);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
}
.lib-picker {
  width: min(520px, calc(100vw - 32px));
  max-height: min(640px, calc(100vh - 64px));
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--surface-2) 92%, transparent);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--elev-3);
  color: var(--text-primary);
  overflow: hidden;
}
.lib-head {
  padding: var(--space-4) var(--space-4) var(--space-3);
}
.lib-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.5rem;
}
.lib-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0 var(--space-4) var(--space-2);
  padding: 0 var(--space-3);
  height: 38px;
  border-radius: var(--radius-full, 999px);
  background: var(--surface-3);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}
.lib-search:focus-within {
  border-color: var(--accent);
}
.lib-search input {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font: inherit;
}
.lib-list {
  flex: 1;
  margin: 0;
  list-style: none;
  overflow-y: auto;
  padding: var(--space-1) var(--space-2);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.lib-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2);
  border-radius: var(--radius-md);
  cursor: pointer;
  outline: none;
  transition: background var(--dur-fast) var(--ease-out);
}
.lib-row:hover:not(.off),
.lib-row:focus-visible {
  background: var(--surface-3);
}
.lib-row.off {
  opacity: 0.5;
  cursor: not-allowed;
}
.lib-check {
  flex: none;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  color: transparent;
}
.lib-row.on .lib-check {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast, #fff);
}
.lib-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.lib-name,
.lib-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lib-name {
  font-weight: 500;
}
.lib-sub {
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}
.lib-empty {
  padding: var(--space-4);
  text-align: center;
  color: var(--text-tertiary);
}
.lib-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--border-subtle);
}
</style>
