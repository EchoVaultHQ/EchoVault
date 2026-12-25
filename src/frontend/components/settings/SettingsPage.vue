<template>
  <div class="settings-page">
    <h1 class="sr-only">{{ t("settings.title") }}</h1>

    <div class="settings-header">
      <div class="settings-tabs" role="tablist" :aria-label="t('settings.railLabel')" @keydown="onRailKey">
          <button
            v-for="tab in SETTINGS_TABS"
            :id="`settings-tab-${tab.id}`"
            :key="tab.id"
            ref="tabEls"
            type="button"
            class="tab"
          :title="t(tab.labelKey)"
            :class="{ active: activeTab === tab.id }"
            role="tab"
            aria-controls="settings-panel"
            :aria-selected="activeTab === tab.id ? 'true' : 'false'"
            :tabindex="activeTab === tab.id ? 0 : -1"
            @click="selectTab(tab.id)"
          >
            <component :is="tab.icon" :size="15" class="tab-icon" aria-hidden="true" />
            <span class="tab-label">{{ t(tab.labelKey) }}</span>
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
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import {
  SETTINGS_TABS,
  DEFAULT_TAB,
  resolveTab,
  rememberedTab,
  rememberTab,
} from "./settingsIndex.js"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const tabEls = ref([])
let flashTimer = null
let jumpTimer = null

// One normalised id: ?tab= (with old aliases), else the last tab used, else Audio.
const activeTab = computed(() => resolveTab(route.query.tab) || rememberedTab() || DEFAULT_TAB)
const activeIndex = computed(() => Math.max(0, SETTINGS_TABS.findIndex((x) => x.id === activeTab.value)))
const activePanel = computed(() => SETTINGS_TABS[activeIndex.value].panel)

function selectTab(id) {
  rememberTab(id)
  const { view, ...query } = route.query // a tab opens on its own front page
  router.replace({ query: { ...query, tab: id } })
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

// The top bar's search opens a setting by sending ?focus=<card>.
watch(
  () => route.query.focus,
  (anchor) => {
    if (!anchor) return
    const { focus, ...rest } = route.query
    rememberTab(activeTab.value)
    router.replace({ query: rest })
    clearTimeout(jumpTimer)
    focusCard(anchor, 0)
  },
  { immediate: true },
)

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
  max-width: 45rem;
  min-height: 100%;
  margin: 0 auto;
  container-type: inline-size;
}

/* The tabs float over the page; rows scroll away beneath them. The negative
   top cancels the content area's padding so nothing shows above the header. */
.settings-header {
  position: sticky;
  top: calc(-1 * var(--space-5));
  z-index: 5;
  display: flex;
  justify-content: center;
  margin-top: calc(-1 * var(--space-5));
  padding: var(--space-5) 0 var(--space-3);
}

/* The band behind them: the content card's own colour made opaque, bled to the card's
   edges so it never reads as a box. */
.settings-header::before {
  content: "";
  position: absolute;
  inset: 0 -100vmax;
  z-index: -1;
  background: color-mix(in srgb, var(--surface-1) 86%, var(--surface-0));
}

.settings-tabs {
  display: flex;
  gap: 2px;
  max-width: 100%;
  padding: var(--space-1);
  border-radius: var(--radius-full);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: var(--control-md);
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.tab:hover {
  color: var(--text-primary);
}

.tab.active {
  background: var(--surface-3);
  color: var(--text-primary);
  box-shadow: var(--shadow-raised);
}

.tab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.tab-icon {
  flex: none;
}

.settings-panel {
  min-width: 0;
  padding-top: var(--space-4);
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

/* a narrow column keeps the icons and leaves the names to the tooltips */
@container (max-width: 640px) {
  .tab-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
