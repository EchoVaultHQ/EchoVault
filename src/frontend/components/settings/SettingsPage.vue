<template>
  <div class="settings-page">
    <PageHeader :title="t('settings.title')" />

    <div class="settings-layout">
      <div class="settings-side">
        <label class="search" :class="{ filled: query }">
          <Search :size="15" aria-hidden="true" />
          <input
            v-model="query"
            type="search"
            class="search-input"
            autocomplete="off"
            :aria-label="t('settings.search.label')"
            :placeholder="t('settings.search.placeholder')"
            @keydown.escape="query = ''"
          />
        </label>

        <div v-if="query.trim()" class="results" role="region" :aria-label="t('settings.search.label')">
          <p class="results-count" role="status">{{ resultsLabel }}</p>
          <ul v-if="results.length" class="results-list">
            <li v-for="r in results" :key="r.anchor">
              <button type="button" class="result" @click="jumpTo(r)">
                <span class="result-title">{{ r.title }}</span>
                <span class="result-tab">{{ r.tabLabel }}</span>
              </button>
            </li>
          </ul>
        </div>

        <div
          class="settings-rail"
          role="tablist"
          aria-orientation="vertical"
          :aria-label="t('settings.railLabel')"
          :style="{ '--idx': activeIndex }"
          @keydown="onRailKey"
        >
          <span class="rail-indicator" aria-hidden="true"></span>
          <button
            v-for="tab in SETTINGS_TABS"
            :id="`settings-tab-${tab.id}`"
            :key="tab.id"
            ref="tabEls"
            type="button"
            class="rail-item"
            :class="{ active: activeTab === tab.id }"
            role="tab"
            aria-controls="settings-panel"
            :aria-selected="activeTab === tab.id ? 'true' : 'false'"
            :tabindex="activeTab === tab.id ? 0 : -1"
            @click="selectTab(tab.id)"
          >
            <component :is="tab.icon" :size="15" class="rail-icon" aria-hidden="true" />
            <span class="rail-label">{{ t(tab.labelKey) }}</span>
          </button>
        </div>
      </div>

      <Transition name="panel" mode="out-in">
        <div
          id="settings-panel"
          :key="activeTab"
          class="settings-panel"
          role="tabpanel"
          :aria-labelledby="`settings-tab-${activeTab}`"
        >
          <component :is="activePanel" />
        </div>
      </Transition>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from "vue"
import { useRoute, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { Search } from "@lucide/vue"
import PageHeader from "../ui/PageHeader.vue"
import {
  SETTINGS_TABS,
  SETTINGS_INDEX,
  DEFAULT_TAB,
  resolveTab,
  rememberedTab,
  rememberTab,
} from "./settingsIndex.js"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const tabEls = ref([])
const query = ref("")
let flashTimer = null
let jumpTimer = null

// One normalised id: ?tab= (with old aliases), else the last tab used, else Audio.
const activeTab = computed(() => resolveTab(route.query.tab) || rememberedTab() || DEFAULT_TAB)
const activeIndex = computed(() => Math.max(0, SETTINGS_TABS.findIndex((x) => x.id === activeTab.value)))
const activePanel = computed(() => SETTINGS_TABS[activeIndex.value].panel)

function selectTab(id) {
  rememberTab(id)
  router.replace({ query: { ...route.query, tab: id } })
}

// Tabs pattern: arrows, Home and End move focus and select.
function onRailKey(e) {
  const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"]
  if (!keys.includes(e.key)) return
  const n = SETTINGS_TABS.length
  let next = activeIndex.value
  if (e.key === "Home") next = 0
  else if (e.key === "End") next = n - 1
  else if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (next + 1) % n
  else next = (next - 1 + n) % n
  e.preventDefault()
  selectTab(SETTINGS_TABS[next].id)
  nextTick(() => tabEls.value[next]?.focus())
}

// ---- search -------------------------------------------------------------------

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  return SETTINGS_INDEX.map((e) => ({
    ...e,
    title: t(e.title),
    description: e.desc ? t(e.desc) : "",
    tabLabel: t(SETTINGS_TABS.find((x) => x.id === e.tab).labelKey),
  }))
    .filter((e) => `${e.title} ${e.description} ${e.tabLabel}`.toLowerCase().includes(q))
    .slice(0, 8)
})

const resultsLabel = computed(() =>
  results.value.length
    ? t("settings.search.results", { count: results.value.length }, results.value.length)
    : t("settings.search.noResults", { query: query.value.trim() }),
)

function jumpTo(entry) {
  query.value = ""
  if (entry.tab !== activeTab.value) selectTab(entry.tab)
  clearTimeout(jumpTimer)
  focusCard(entry.anchor, 0)
}

// The panel may still be swapping in, so wait (briefly) for the card to exist,
// then scroll to it, focus it and flash it.
function focusCard(anchor, attempt) {
  const el = document.getElementById(`setting-${anchor}`)
  if (!el) {
    if (attempt < 20) jumpTimer = setTimeout(() => focusCard(anchor, attempt + 1), 30)
    return
  }
  const reduced = document.documentElement.dataset.motion === "reduced" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  el.scrollIntoView?.({ block: "start", behavior: reduced ? "auto" : "smooth" })
  el.setAttribute("tabindex", "-1")
  el.focus({ preventScroll: true })
  el.classList.add("flash")
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => el.classList.remove("flash"), 1300)
}

onBeforeUnmount(() => {
  clearTimeout(flashTimer)
  clearTimeout(jumpTimer)
})
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 100%;
  container-type: inline-size;
}

.settings-layout {
  --row-h: 40px;
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: var(--space-6);
  align-items: start;
}

.settings-side {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-3);
  height: 36px;
  border-radius: var(--radius-full);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--text-tertiary);
}

.search:focus-within {
  box-shadow: inset 0 0 0 1px var(--accent);
}

.search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.search-input::placeholder {
  color: var(--text-tertiary);
}

.results {
  padding: var(--space-2);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
}

.results-count {
  margin: 0;
  padding: var(--space-1) var(--space-2);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.results-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.result {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  padding: var(--space-2);
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.result:hover,
.result:focus-visible {
  background: var(--surface-3);
}

.result:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.result-title {
  font-size: var(--font-size-sm);
}

.result-tab {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.settings-rail {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-1);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
}

/* One sliding pill behind the active row (transform only) */
.rail-indicator {
  position: absolute;
  top: var(--space-1);
  left: var(--space-1);
  right: var(--space-1);
  height: var(--row-h);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-raised);
  transform: translateY(calc(var(--idx, 0) * (var(--row-h) + 2px)));
  transition: transform var(--dur-base) var(--ease-spring);
}

.rail-item {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  height: var(--row-h);
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: color var(--dur-fast) var(--ease-out);
}

.rail-item:hover,
.rail-item.active {
  color: var(--text-primary);
}

.rail-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.rail-icon {
  flex: none;
}

.rail-item.active .rail-icon {
  color: var(--accent);
}

.rail-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.settings-panel {
  min-width: 0;
}

.panel-enter-active {
  transition: opacity var(--dur-base) var(--ease-out);
}
.panel-leave-active {
  transition: opacity var(--dur-instant) var(--ease-in-out);
}
.panel-enter-from,
.panel-leave-to {
  opacity: 0;
}

@container (max-width: 760px) {
  .settings-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .settings-side {
    position: static;
  }
  .settings-rail {
    flex-direction: row;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .rail-indicator {
    display: none;
  }
  .rail-item.active {
    background: var(--surface-3);
  }
}
</style>
