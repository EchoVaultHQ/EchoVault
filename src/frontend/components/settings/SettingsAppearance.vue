<template>
  <SettingsSection :title="t('settings.appearance.title')" :description="t('settings.appearance.description')">
    <SettingCard
      id="setting-theme"
      :title="t('settings.appearance.themeMode.title')"
      :description="t('settings.appearance.themeMode.description')"
    >
      <template #icon><SwatchBook :size="22" /></template>

      <div class="theme-grid" role="radiogroup" :aria-label="t('settings.appearance.themeMode.groupLabel')">
        <button
          v-for="(theme, i) in THEMES"
          :key="theme.id"
          type="button"
          class="theme-card"
          :class="{ active: themeStore.themeId === theme.id }"
          :data-theme-id="theme.id"
          role="radio"
          :aria-checked="themeStore.themeId === theme.id ? 'true' : 'false'"
          :tabindex="tabStop(themeIndex, i)"
          @click="themeStore.setTheme(theme.id)"
          @keydown="onRadioKeydown"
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
      id="setting-accent"
      :title="t('settings.appearance.accent.title')"
      :description="t('settings.appearance.accent.description')"
    >
      <template #icon><Pipette :size="22" /></template>

      <p v-if="isAlbum" class="note accent-album-note">{{ t("settings.appearance.accent.albumNote") }}</p>
      <div
        class="color-grid"
        :class="{ disabled: isAlbum }"
        role="radiogroup"
        :aria-label="t('settings.appearance.accent.groupLabel')"
        :aria-disabled="isAlbum ? 'true' : undefined"
      >
        <button
          v-for="(color, i) in accentStore.accentColors"
          :key="color.key"
          type="button"
          class="color-swatch"
          :class="[{ active: accentStore.accentColor === color.value }, onSwatch(color.value)]"
          :style="{ background: color.value }"
          role="radio"
          :aria-checked="accentStore.accentColor === color.value ? 'true' : 'false'"
          :aria-label="t(`settings.appearance.accent.accentNames.${color.key}`)"
          :title="t(`settings.appearance.accent.accentNames.${color.key}`)"
          :disabled="isAlbum"
          :tabindex="tabStop(accentIndex, i)"
          @click="pickAccent(color.value)"
          @keydown="onRadioKeydown"
        >
          <Check v-if="accentStore.accentColor === color.value" :size="18" aria-hidden="true" />
        </button>
      </div>
      <BaseButton
        v-if="accentStore.accentColor"
        class="accent-reset"
        size="sm"
        variant="ghost"
        @click="accentStore.resetAccent()"
      >
        {{ t("settings.appearance.accent.reset") }}
      </BaseButton>
    </SettingCard>

    <SettingCard
      id="setting-ambient"
      :title="t('settings.appearance.ambient.title')"
      :description="t('settings.appearance.ambient.description')"
    >
      <template #icon><Sparkles :size="22" /></template>

      <div class="toggle-row ambient-row">
        <span id="ambient-label">{{ t("settings.appearance.ambient.toggle") }}</span>
        <ToggleSwitch
          labelledby="ambient-label"
          :model-value="dynamicColor.ambientEnabled"
          @update:model-value="dynamicColor.setAmbient"
        />
      </div>
    </SettingCard>

    <SettingCard
      id="setting-motion"
      :title="t('settings.appearance.motion.title')"
      :description="t('settings.appearance.motion.description')"
    >
      <template #icon><Activity :size="22" /></template>

      <div class="toggle-row">
        <span id="motion-label">{{ t("settings.appearance.motion.reduce") }}</span>
        <ToggleSwitch
          labelledby="motion-label"
          :model-value="motionStore.reduceMotion"
          @update:model-value="motionStore.setReduceMotion"
        />
      </div>
    </SettingCard>
  </SettingsSection>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { SwatchBook, Pipette, Check, Activity, Sparkles } from "@lucide/vue"
import { useThemeStore } from "../../store/theme.js"
import { useAccentStore } from "../../store/accent.js"
import { useMotionStore } from "../../store/motion.js"
import { useDynamicColorStore } from "../../store/dynamicColor.js"
import { THEMES } from "../../utils/themes.js"
import { onRadioKeydown, tabStop } from "../../utils/radioNav.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"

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

const themeIndex = computed(() => THEMES.findIndex((th) => th.id === themeStore.themeId))
const accentIndex = computed(() => accentStore.accentColors.findIndex((c) => c.value === accentStore.accentColor))

// Pick a check-mark colour that stays readable on the swatch (relative luminance).
function onSwatch(hex) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "on-light" : "on-dark"
}
</script>

<style scoped>
.note {
  margin: 0 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  font-size: var(--font-size-base);
  color: var(--text-primary);
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: var(--space-4);
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2);
  border: none;
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  cursor: pointer;
  text-align: left;
  transition: box-shadow var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.theme-card:hover {
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.theme-card:focus-visible,
.color-swatch:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.theme-card.active {
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-0));
  box-shadow: inset 0 0 0 2px var(--accent);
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
  border-radius: var(--radius-sm);
}

.preview-line {
  position: absolute;
  left: 62%;
  top: 24%;
  width: 28%;
  height: 6px;
  border-radius: var(--radius-full);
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
  padding: 0 var(--space-1) var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  color: var(--text-primary);
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(50px, 1fr));
  gap: var(--space-4);
}

.color-grid.disabled {
  opacity: 0.55;
}

.color-swatch {
  aspect-ratio: 1;
  border: none;
  border-radius: var(--radius-lg);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform var(--dur-fast) var(--ease-out);
}

.color-swatch:disabled {
  cursor: not-allowed;
}

.color-swatch.on-dark {
  color: var(--ink-on-dark);
}

.color-swatch.on-light {
  color: var(--ink-on-light);
}

.color-swatch:hover:not(:disabled) {
  transform: scale(1.06);
}

.color-swatch.active {
  box-shadow: 0 0 0 2px var(--surface-1), 0 0 0 4px var(--text-primary);
}

.accent-reset {
  margin-top: var(--space-3);
}
</style>
