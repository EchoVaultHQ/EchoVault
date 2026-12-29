<template>
  <nav ref="navEl" class="source-tabs" :aria-label="t('sources.nav')">
    <router-link
      v-for="tab in tabs"
      :key="tab.to"
      :to="tab.to"
      class="source-tab"
      :class="{ active: route.path === tab.to }"
      :aria-current="route.path === tab.to ? 'page' : undefined"
    >
      <HardDrive v-if="tab.type === 'local'" :size="16" aria-hidden="true" />
      <BrandMark v-else :type="tab.type" :size="16" aria-hidden="true" />
      <span class="source-name">{{ tab.label }}</span>
      <span v-if="tab.state" class="source-state">{{ tab.state }}</span>
    </router-link>
    <router-link class="source-tab connect" :aria-label="t('sources.connect')" :title="t('sources.connect')" :to="{ path: '/settings', query: { tab: 'connectors' } }">
      <Plus :size="16" aria-hidden="true" /><span class="connect-label">{{ t("sources.connect") }}</span>
    </router-link>
  </nav>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute } from "vue-router"
import { HardDrive, Plus } from "@lucide/vue"
import { useSourcesStore } from "../store/sources.js"
import BrandMark from "./ui/BrandMark.vue"

const { t } = useI18n()
const route = useRoute()
const sources = useSourcesStore()
sources.load().catch((err) => window.api?.warn?.(`source tabs :: sources failed: ${err?.message || err}`))

const STATE_KEYS = { offline: "sources.offline", "signed-out": "sources.signedOut", syncing: "sources.syncing" }
const tabs = computed(() =>
  sources.tabs.map((s) => ({
    ...s,
    label: s.name || t("sources.local"),
    state: STATE_KEYS[s.status] ? t(STATE_KEYS[s.status]) : "",
  })),
)

// the rail button comes back to the source you were on; with many sources, keep it in view
const navEl = ref(null)
watch(
  () => route.path,
  (path) => {
    sources.remember(path)
    nextTick(() => navEl.value?.querySelector(".active")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }))
  },
  { immediate: true },
)
</script>

<style scoped>
.source-tabs {
  display: flex;
  gap: var(--space-1);
  margin-bottom: var(--space-5);
  padding-bottom: var(--space-3);
  border-bottom: 1px solid var(--border-subtle);
  overflow-x: auto;
  scrollbar-width: none;
}

.source-tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-full);
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  white-space: nowrap;
}

.source-tab:hover {
  color: var(--text-primary);
  background: var(--surface-2);
}

.source-tab.active {
  color: var(--text-primary);
  background: var(--surface-3);
}

.source-tab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.source-name {
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
}

.source-state {
  font-size: var(--font-size-xs, 0.75rem);
  color: var(--text-tertiary);
}

.connect {
  margin-left: auto;
  color: var(--text-tertiary);
}

@media (max-width: 960px) {
  .connect-label {
    display: none;
  }
}
</style>
