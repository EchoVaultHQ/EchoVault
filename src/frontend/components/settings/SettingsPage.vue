<template>
  <div class="settings-page">
    <div class="settings-hero glow-hero has-shader">
      <ShaderBackground variant="clouds" :intensity="0.3" />
      <PageHeader :title="t('settings.title')" :meta="metaLine" />
    </div>

    <div class="settings-layout">
      <nav class="settings-rail" role="tablist" :style="{ '--idx': activeIndex }">
        <span class="rail-indicator" aria-hidden="true"></span>
        <button
          v-for="(tab, i) in tabs"
          :key="tab.id"
          class="rail-item"
          :class="{ active: activeTab === tab.id }"
          role="tab"
          :aria-selected="activeTab === tab.id ? 'true' : 'false'"
          :style="{ '--i': i }"
          @click="selectTab(tab.id)"
        >
          <span class="rail-num">{{ String(i + 1).padStart(2, "0") }}</span>
          <component :is="tab.icon" :size="15" class="rail-icon" />
          <span class="rail-label">{{ t(tab.labelKey) }}</span>
        </button>
      </nav>

      <Transition name="panel" mode="out-in">
        <div :key="activeTab" class="settings-panel">
          <component :is="activePanel" />
        </div>
      </Transition>
    </div>
  </div>
</template>

<script setup>
import ShaderBackground from "../ui/ShaderBackground.vue"
import { computed } from "vue"
import PageHeader from "../ui/PageHeader.vue"
import { useRoute, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { User, Palette, Languages, SlidersHorizontal, Link, Headphones, Keyboard, Info } from "@lucide/vue"
import SettingsProfile from "./SettingsProfile.vue"
import SettingsAppearance from "./SettingsAppearance.vue"
import SettingsLanguage from "./SettingsLanguage.vue"
import SettingsAudio from "./SettingsAudio.vue"
import SettingsConnectors from "./SettingsConnectors.vue"
import SettingsDevices from "./SettingsDevices.vue"
import SettingsShortcuts from "./SettingsShortcuts.vue"
import SettingsAbout from "./SettingsAbout.vue"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const tabs = [
  { id: "profile", labelKey: "settings.tabs.profile", icon: User },
  { id: "appearance", labelKey: "settings.tabs.appearance", icon: Palette },
  { id: "language", labelKey: "settings.tabs.language", icon: Languages },
  { id: "audio", labelKey: "settings.tabs.audio", icon: SlidersHorizontal },
  { id: "connectors", labelKey: "settings.tabs.connectors", icon: Link },
  { id: "devices", labelKey: "settings.tabs.audioDevices", icon: Headphones },
  { id: "shortcuts", labelKey: "settings.tabs.shortcuts", icon: Keyboard },
  { id: "about", labelKey: "settings.tabs.about", icon: Info },
]

const panels = {
  profile: SettingsProfile,
  appearance: SettingsAppearance,
  language: SettingsLanguage,
  audio: SettingsAudio,
  connectors: SettingsConnectors,
  devices: SettingsDevices,
  shortcuts: SettingsShortcuts,
  about: SettingsAbout,
}

const activeTab = computed(() => route.query.tab || "appearance")
const activeIndex = computed(() => Math.max(0, tabs.findIndex((x) => x.id === activeTab.value)))
const activePanel = computed(() => panels[activeTab.value] || SettingsAppearance)
const metaLine = computed(() => {
  const n = String(activeIndex.value + 1).padStart(2, "0")
  return `settings / ${n} / ${activeTab.value}`
})

function selectTab(id) {
  router.replace({ query: { ...route.query, tab: id } })
}
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 100%;
}

.settings-hero {
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) var(--space-2);
  padding: var(--space-6) var(--space-5) var(--space-3);
}

.settings-layout {
  --row-h: 40px;
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: var(--space-6);
  align-items: start;
}

.settings-rail {
  position: sticky;
  top: 0;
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
  border-radius: var(--radius-md);
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 35ms);
  transition: color var(--dur-fast) var(--ease-out);
}

.rail-item:hover,
.rail-item.active {
  color: var(--text-primary);
}

.rail-num {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.rail-icon {
  flex: none;
  transition: transform var(--dur-base) var(--ease-spring), color var(--dur-fast) var(--ease-out);
}

.rail-item:hover .rail-icon {
  transform: scale(1.15);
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

/* Cards cascade in when a panel mounts */
.settings-panel :deep(.setting-card) {
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}
.settings-panel :deep(.setting-card:nth-child(2)) { animation-delay: 50ms; }
.settings-panel :deep(.setting-card:nth-child(3)) { animation-delay: 100ms; }
.settings-panel :deep(.setting-card:nth-child(4)) { animation-delay: 150ms; }
.settings-panel :deep(.setting-card:nth-child(5)) { animation-delay: 200ms; }
.settings-panel :deep(.setting-card:nth-child(n + 6)) { animation-delay: 250ms; }

.panel-enter-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out);
}
.panel-leave-active {
  transition: opacity var(--dur-instant) var(--ease-in-out);
}
.panel-enter-from {
  opacity: 0;
  transform: translateX(10px);
}
.panel-leave-to {
  opacity: 0;
}

@media (max-width: 760px) {
  .settings-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .settings-rail {
    position: relative;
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
  .rail-num {
    display: none;
  }
}
</style>
