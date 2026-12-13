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
        <p class="lib-sub-title">{{ t("enhanceStudio.librarySubtitle") }}</p>
      </header>

      <div class="lib-search-wrap">
        <label class="lib-search">
          <Search :size="18" aria-hidden="true" />
          <input
            ref="searchEl"
            v-model="query"
            type="text"
            :placeholder="t('enhanceStudio.librarySearch')"
            :aria-label="t('enhanceStudio.librarySearch')"
            autocomplete="off"
            spellcheck="false"
          />
          <button
            v-if="query"
            type="button"
            class="lib-clear"
            :aria-label="t('enhanceStudio.libraryClear')"
            @click="clearQuery"
          >
            <X :size="16" aria-hidden="true" />
          </button>
        </label>
      </div>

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
        <li v-if="loading" class="lib-state" data-testid="loading">{{ t("enhanceStudio.libraryLoading") }}</li>
        <li v-else-if="loadError" class="lib-state" role="alert" data-testid="load-error">{{ t("enhanceStudio.libraryError") }}</li>
        <li v-else-if="!hasQuery" class="lib-state" data-testid="search-hint">
          <Search :size="22" aria-hidden="true" />
          <span>{{ t("enhanceStudio.libraryHint") }}</span>
        </li>
        <li v-else-if="!visible.length" class="lib-state">{{ t("enhanceStudio.libraryEmpty") }}</li>
        <li v-else-if="overflow" class="lib-more" data-testid="more">{{ t("enhanceStudio.libraryMore", { count: LIMIT }) }}</li>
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
import { Search, Check, X } from "@lucide/vue"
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
// Large libraries: never render the whole list. Only matches are shown, capped.
const LIMIT = 50

const index = ref([]) // [{ track, hay }] built once after load
const query = ref("")
const selected = ref(new Set())
const searchEl = ref(null)
const loading = ref(true)
const loadError = ref(false)

const hasQuery = computed(() => query.value.trim().length > 0)

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  const terms = q.split(/\s+/)
  return index.value.filter((e) => terms.every((term) => e.hay.includes(term)))
})
const overflow = computed(() => matches.value.length > LIMIT)

// Eligibility is only computed for the rows actually shown.
const visible = computed(() =>
  matches.value.slice(0, LIMIT).map(({ track }) => {
    const el = getEnhanceEligibility(track, { platformSupported: store.engine.supported !== false })
    return {
      track,
      ok: el.ok,
      reasonText: el.ok ? "" : t(`enhance.disabled.${REASON_KEYS[el.reason] ?? "unsupportedFormat"}`),
    }
  }),
)

function toggle(row) {
  if (!row.ok) return
  const next = new Set(selected.value)
  if (next.has(row.track.id)) next.delete(row.track.id)
  else next.add(row.track.id)
  selected.value = next
}

function clearQuery() {
  query.value = ""
  searchEl.value?.focus()
}

async function confirm() {
  // selections persist across searches; only eligible rows can be selected
  const ids = [...selected.value]
  if (!ids.length) return
  await store.addLibraryTracks(ids)
  emit("close")
}

onMounted(async () => {
  try {
    const all = (await window.api.getTracks()) ?? []
    index.value = all.map((track) => ({
      track,
      hay: `${track.title ?? ""} ${track.artist ?? ""} ${track.album ?? ""}`.toLowerCase(),
    }))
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
  width: min(680px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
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
  padding: var(--space-5) var(--space-5) var(--space-3);
}
.lib-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-2xl);
  line-height: 1.15;
}
.lib-sub-title {
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.lib-search-wrap {
  padding: 0 var(--space-5) var(--space-3);
}
.lib-search {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  box-sizing: border-box;
  height: 48px;
  padding: 0 var(--space-3) 0 var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--surface-3);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  transition: border-color var(--dur-fast) var(--ease-out);
}
.lib-search:focus-within {
  border-color: var(--accent);
  color: var(--text-primary);
}
.lib-search input {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-md, 1rem);
}
.lib-search input::placeholder {
  color: var(--text-tertiary);
}
.lib-clear {
  flex: none;
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.lib-clear:hover {
  background: var(--surface-2);
  color: var(--text-primary);
}
.lib-clear:focus-visible {
  outline: 2px solid var(--accent);
}
.lib-list {
  /* fixed height so the dialog doesn't jump between the hint and results */
  height: 340px;
  flex: none;
  margin: 0;
  list-style: none;
  overflow-y: auto;
  padding: var(--space-1) var(--space-3);
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-top: 1px solid var(--border-subtle);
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
  color: var(--accent-contrast);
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
.lib-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-4);
  text-align: center;
  color: var(--text-tertiary);
}
.lib-more {
  padding: var(--space-3);
  text-align: center;
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}
.lib-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-5);
  border-top: 1px solid var(--border-subtle);
}
</style>
