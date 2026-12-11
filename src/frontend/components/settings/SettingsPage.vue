<template>
  <div class="settings-page">
    <PageHeader :title="t('settings.title')" />

    <div class="pill-row">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="pill"
        :class="{ active: activeTab === tab.id }"
        @click="selectTab(tab.id)"
      >
        <component :is="tab.icon" :size="14" /> {{ t(tab.labelKey) }}
      </button>
    </div>

    <SettingsProfile v-if="activeTab === 'profile'" />
    <SettingsAppearance v-else-if="activeTab === 'appearance'" />
    <SettingsLanguage v-else-if="activeTab === 'language'" />
    <SettingsAudio v-else-if="activeTab === 'audio'" />
    <SettingsConnectors v-else-if="activeTab === 'connectors'" />
    <SettingsDevices v-else-if="activeTab === 'devices'" />
    <SettingsShortcuts v-else-if="activeTab === 'shortcuts'" />
    <SettingsAbout v-else-if="activeTab === 'about'" />
  </div>
</template>

<script setup>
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

const activeTab = computed(() => route.query.tab || "appearance")

function selectTab(id) {
  router.replace({ query: { ...route.query, tab: id } })
}
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 100%;
}

.pill-row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 24px;
}

.pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: var(--radius-full);
  background: var(--side-nav-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.pill:hover {
  background: var(--hover-bg);
  border-color: var(--accent);
}

.pill.active {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
  cursor: default;
}
</style>
