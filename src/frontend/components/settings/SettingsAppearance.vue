<template>
  <div class="tab-content">
    <h2 class="section-title">{{ t("settings.appearance.title") }}</h2>
    <p class="section-description">{{ t("settings.appearance.description") }}</p>

    <SettingCard
      :title="t('settings.appearance.themeMode.title')"
      :description="t('settings.appearance.themeMode.description')"
    >
      <template #icon><Palette :size="22" /></template>

      <div class="theme-grid">
        <button
          v-for="theme in THEMES"
          :key="theme.id"
          class="theme-card"
          :class="{ active: themeStore.themeId === theme.id }"
          :data-theme-id="theme.id"
          :aria-pressed="themeStore.themeId === theme.id"
          @click="themeStore.setTheme(theme.id)"
        >
          <span
            class="theme-preview"
            :style="{ background: theme.preview.bg, color: theme.preview.text }"
          >
            <span class="preview-surface" :style="{ background: theme.preview.surface }"></span>
            <span class="preview-line" :style="{ background: theme.preview.text }"></span>
            <span class="preview-dot" :style="{ background: theme.preview.accent }"></span>
          </span>
          <span class="theme-label">{{ t(theme.labelKey) }}</span>
        </button>
      </div>
    </SettingCard>

    <SettingCard
      :title="t('settings.appearance.accent.title')"
      :description="t('settings.appearance.accent.description')"
    >
      <template #icon><Palette :size="22" /></template>

      <p v-if="isAlbum" class="accent-album-note">{{ t("settings.appearance.accent.albumNote") }}</p>
      <div class="color-grid" :class="{ disabled: isAlbum }">
        <div
          v-for="color in accentStore.accentColors"
          :key="color.key"
          @click="pickAccent(color.value)"
          class="color-swatch"
          :class="{ active: accentStore.accentColor === color.value }"
          :style="{ background: color.value }"
        >
          <Check v-if="accentStore.accentColor === color.value" :size="18" />
        </div>
      </div>
      <button
        v-if="accentStore.accentColor"
        class="accent-reset"
        @click="accentStore.resetAccent()"
      >
        {{ t("settings.appearance.accent.reset") }}
      </button>
    </SettingCard>

    <SettingCard
      :title="t('settings.appearance.ambient.title')"
      :description="t('settings.appearance.ambient.description')"
    >
      <template #icon><Sparkles :size="22" /></template>

      <div class="ambient-row motion-row">
        <span>{{ t("settings.appearance.ambient.toggle") }}</span>
        <ToggleSwitch
          :model-value="dynamicColor.ambientEnabled"
          @update:model-value="dynamicColor.setAmbient"
        />
      </div>
    </SettingCard>

    <SettingCard
      :title="t('settings.appearance.motion.title')"
      :description="t('settings.appearance.motion.description')"
    >
      <template #icon><Activity :size="22" /></template>

      <div class="motion-row">
        <span>{{ t("settings.appearance.motion.reduce") }}</span>
        <ToggleSwitch
          :model-value="motionStore.reduceMotion"
          @update:model-value="motionStore.setReduceMotion"
        />
      </div>
    </SettingCard>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Palette, Check, Activity, Sparkles } from "@lucide/vue"
import { useThemeStore } from "../../store/theme.js"
import { useAccentStore } from "../../store/accent.js"
import { useMotionStore } from "../../store/motion.js"
import { useDynamicColorStore } from "../../store/dynamicColor.js"
import { THEMES } from "../../utils/themes.js"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"

const { t } = useI18n()
const themeStore = useThemeStore()
const accentStore = useAccentStore()
const motionStore = useMotionStore()
const dynamicColor = useDynamicColorStore()

// The Album theme derives its accent from the cover, so manual accents are inert there.
const isAlbum = computed(() => themeStore.themeId === "album")
function pickAccent(value) {
  if (!isAlbum.value) accentStore.setAccent(value)
}
</script>

<style scoped>
.tab-content {
  max-width: 900px;
}

.section-title {
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 2rem;
  color: var(--text-primary);
  margin: 0 0 0.5rem 0;
}

.section-description {
  font-size: 1rem;
  color: var(--text-secondary);
  margin: 0 0 2rem 0;
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: 1rem;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding: 0.5rem;
  border: 2px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  cursor: pointer;
  text-align: left;
  transition: transform var(--dur-fast) var(--ease-spring),
    border-color var(--dur-fast) var(--ease-out);
}

.theme-card:hover {
  transform: translateY(-2px);
  border-color: var(--border-strong);
}

.theme-card:active {
  transform: scale(0.97);
}

.theme-card.active {
  border-color: var(--accent);
}

.theme-preview {
  position: relative;
  display: block;
  aspect-ratio: 16 / 10;
  border-radius: var(--radius-md);
  overflow: hidden;
}

.preview-surface {
  position: absolute;
  inset: 12% 45% 12% 8%;
  border-radius: 6px;
}

.preview-line {
  position: absolute;
  left: 62%;
  top: 24%;
  width: 28%;
  height: 6px;
  border-radius: 3px;
  opacity: 0.7;
}

.preview-dot {
  position: absolute;
  right: 10%;
  bottom: 16%;
  width: 16px;
  height: 16px;
  border-radius: 50%;
}

.theme-label {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-primary);
  padding: 0 0.25rem 0.25rem;
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(50px, 1fr));
  gap: 1rem;
}

.color-swatch {
  aspect-ratio: 1;
  border-radius: var(--radius-lg);
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  border: 3px solid transparent;
}

.color-swatch:hover {
  transform: scale(1.1);
  box-shadow: var(--shadow-md);
}

.color-swatch.active {
  border-color: var(--text-primary);
  transform: scale(1.1);
}

.color-grid.disabled {
  opacity: 0.4;
  pointer-events: none;
}

.accent-album-note {
  margin: 0 0 1rem;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.accent-reset {
  margin-top: 1rem;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  cursor: pointer;
  text-decoration: underline;
}

.accent-reset:hover {
  color: var(--text-primary);
}

.motion-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
</style>
