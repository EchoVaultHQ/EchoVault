<template>
  <div class="tab-content">
    <h2 class="section-title">{{ t("settings.audio.title") }}</h2>
    <p class="section-description">{{ t("settings.audio.description") }}</p>

    <SettingCard :title="t('settings.audio.engine.title')" :description="t('settings.audio.engine.description')">
      <template #icon><Cpu :size="22" /></template>

      <div class="device-list">
        <button
          class="device-option"
          :class="{ active: player.playbackEngine === 'web' }"
          :disabled="switching"
          @click="player.setPlaybackEngine('web')"
        >
          <span class="engine-option">
            <span class="lang-name">{{ t("settings.audio.engine.web") }}</span>
            <span class="engine-hint">{{ t("settings.audio.engine.webHint") }}</span>
          </span>
          <Check v-if="player.playbackEngine === 'web'" :size="18" />
        </button>

        <button
          class="device-option"
          :class="{ active: player.playbackEngine === 'native' }"
          :disabled="switching"
          @click="player.setPlaybackEngine('native')"
        >
          <span class="engine-option">
            <span class="lang-name">
              {{ t("settings.audio.engine.native") }}
              <span class="engine-badge">{{ t("settings.audio.engine.experimental") }}</span>
            </span>
            <span class="engine-hint">{{ t("settings.audio.engine.nativeHint", { size: "3 MB" }) }}</span>
          </span>
          <Check v-if="player.playbackEngine === 'native'" :size="18" />
        </button>
      </div>

      <p v-if="engineMessage" class="engine-status" :class="{ error: player.engineSwitch.phase === 'failed' }" role="status">
        {{ engineMessage }}
      </p>
      <p v-if="player.playbackEngine === 'native'" class="engine-status">
        {{ t("settings.audio.engine.normalizationNote") }}
      </p>
    </SettingCard>

    <SettingCard
      :title="t('settings.audio.equalizer.title')"
      :description="t('settings.audio.equalizer.description')"
    >
      <template #icon><SlidersHorizontal :size="22" /></template>

      <div class="row">
        <span>{{ t("settings.audio.equalizer.enable") }}</span>
        <ToggleSwitch
          :modelValue="player.eqEnabled"
          @update:modelValue="player.setEQEnabled"
        />
      </div>
      <EqualizerPanel
        :bands="player.eqBands"
        :preset="player.eqPreset"
        :enabled="player.eqEnabled"
        @update-band="(i, v) => player.setEQBand(i, v)"
        @update-preset="(name) => player.applyEQPreset(name)"
      />
    </SettingCard>

    <SettingCard
      :title="t('settings.audio.normalization.title')"
      :description="t('settings.audio.normalization.description')"
    >
      <template #icon><Volume2 :size="22" /></template>

      <div class="row">
        <span>{{ t("settings.audio.normalization.enable") }}</span>
        <ToggleSwitch
          :modelValue="player.normalizationEnabled"
          @update:modelValue="player.setNormalizationEnabled"
        />
      </div>
    </SettingCard>

    <SettingCard
      v-if="loudness.engineSupported"
      :title="t('settings.audio.loudness.title')"
      :description="t('settings.audio.loudness.description')"
    >
      <template #icon><AudioLines :size="22" /></template>

      <p class="engine-status loudness-summary">{{ loudnessSummary }}</p>

      <div v-if="loudness.running || loudness.installing" class="loudness-progress" role="status">
        <div
          class="loudness-bar"
          role="progressbar"
          :aria-valuenow="loudnessBarPct"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="loudness-bar-fill" :style="{ width: loudnessBarPct + '%' }"></div>
        </div>
        <p class="engine-status">{{ loudnessProgressText }}</p>
      </div>

      <p v-if="loudnessError" class="engine-status error" role="alert">{{ loudnessError }}</p>

      <div class="loudness-actions">
        <BaseButton v-if="loudness.running" variant="secondary" :disabled="loudness.scan.phase === 'stopping'" @click="loudness.cancel()">
          {{ loudness.scan.phase === "stopping" ? t("settings.audio.loudness.stopping") : t("settings.audio.loudness.stop") }}
        </BaseButton>
        <BaseButton v-else variant="primary" :loading="loudness.installing" @click="loudness.start()">
          {{ loudnessStartLabel }}
        </BaseButton>
        <BaseButton variant="ghost" :disabled="loudness.busy || loudness.library.scanned === 0" @click="confirmReset">
          {{ t("settings.audio.loudness.reset") }}
        </BaseButton>
      </div>
      <p class="engine-status">{{ t("settings.audio.loudness.note") }}</p>
    </SettingCard>
  </div>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { computed, onMounted, onBeforeUnmount } from "vue"
import { SlidersHorizontal, Volume2, Cpu, Check, AudioLines } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import { useLoudnessStore } from "../../store/loudness.js"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"
import EqualizerPanel from "../EqualizerPanel.vue"

const { t } = useI18n()
const player = usePlayerStore()
const loudness = useLoudnessStore()

onMounted(() => {
  loudness.subscribe()
  loudness.refresh().catch(() => {})
})
onBeforeUnmount(() => loudness.unsubscribe())

const loudnessSummary = computed(() => {
  const { total, scanned } = loudness.library
  if (total === 0) return t("settings.audio.loudness.emptyLibrary")
  if (loudness.scan.phase === "done" && scanned >= total) return t("settings.audio.loudness.allDone", { total })
  return t("settings.audio.loudness.summary", { scanned, total })
})

const loudnessBarPct = computed(() => (loudness.installing ? (loudness.installPct ?? 0) : loudness.pct))

const loudnessProgressText = computed(() => {
  if (loudness.installing) return t("settings.audio.loudness.installing", { pct: loudness.installPct ?? 0 })
  const { done, total, title } = loudness.scan
  const base = t("settings.audio.loudness.progress", { done, total })
  return title ? `${base} — ${title}` : base
})

const loudnessStartLabel = computed(() => {
  if (loudness.installing) return t("settings.audio.loudness.installingShort")
  const { total, scanned } = loudness.library
  return scanned > 0 && scanned < total ? t("settings.audio.loudness.resume") : t("settings.audio.loudness.start")
})

// The scan's own failure (the engine died, ...) or why it could not begin.
const loudnessError = computed(() => {
  if (loudness.message) return t("settings.audio.loudness.failed", { error: loudness.message })
  if (loudness.scan.phase === "error") return t("settings.audio.loudness.failed", { error: loudness.scan.error?.message || "" })
  return ""
})

function confirmReset() {
  if (window.confirm(t("settings.audio.loudness.confirmReset"))) loudness.reset()
}

const switching = computed(() => ["installing", "starting"].includes(player.engineSwitch.phase))

const engineMessage = computed(() => {
  const { phase, pct, error } = player.engineSwitch
  if (phase === "installing") {
    return pct == null
      ? t("settings.audio.engine.installingUnknown")
      : t("settings.audio.engine.installing", { pct })
  }
  if (phase === "starting") return t("settings.audio.engine.starting")
  if (phase === "failed") return t("settings.audio.engine.failed", { error })
  return ""
})
</script>

<style scoped>
.tab-content {
  max-width: 900px;
}

.section-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-color);
  margin: 0 0 0.5rem 0;
}

.section-description {
  font-size: 1rem;
  color: var(--muted-text);
  margin: 0 0 2rem 0;
}

/* Same option-list look as the output device list (those styles are scoped to SettingsDevices). */
.device-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.device-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  padding: 1.25rem;
  border: 1px solid var(--border-color);
  background: var(--bg-color);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: left;
  color: var(--text-color);
}

.device-option:hover:not(:disabled) {
  border-color: var(--accent);
  transform: translateX(4px);
}

.device-option:disabled {
  opacity: 0.6;
  cursor: progress;
}

.device-option.active {
  border-color: var(--accent);
  background: var(--hover-bg);
}

.device-option svg {
  color: var(--accent);
  flex-shrink: 0;
}

.lang-name {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-color);
}

.engine-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
}

.engine-hint {
  font-size: 0.8rem;
  color: var(--muted-text);
}

.engine-badge {
  margin-left: 0.5rem;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.7rem;
  border: 1px solid var(--muted-text);
  color: var(--muted-text);
}

.engine-status {
  margin: 0.75rem 0 0;
  font-size: 0.85rem;
  color: var(--muted-text);
  overflow-wrap: anywhere;
}

.engine-status.error {
  color: #e5484d;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.95rem;
  color: var(--text-color);
}

.loudness-summary {
  margin-top: 0;
  color: var(--text-color);
}

.loudness-progress {
  margin-top: 0.75rem;
}

.loudness-bar {
  height: 6px;
  border-radius: 999px;
  background: var(--hover-bg);
  overflow: hidden;
}

.loudness-bar-fill {
  height: 100%;
  background: var(--accent);
  border-radius: inherit;
  transition: width 0.3s ease;
}

.loudness-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: 1rem;
}
</style>
