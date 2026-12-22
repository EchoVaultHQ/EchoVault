<template>
  <SettingsSection class="audio-panel" :title="t('settings.audio.title')" :description="t('settings.audio.description')">
    <SignalPathCard class="hero-slot" />

    <div class="rack">
      <div class="row-a">
        <div class="stack">
        <AudioModule
          id="setting-engine"
          style="--i: 1"
          :title="t('settings.audio.engine.title')"
          :description="t('settings.audio.engine.description')"
          :readout="engineReadout"
        >
          <OptionList
            :model-value="player.playbackEngine"
            variant="segmented"
            :options="engineOptions"
            :disabled="switching"
            :aria-label="t('settings.audio.engine.groupLabel')"
            @update:model-value="(v) => player.setPlaybackEngine(v)"
          />
          <p class="hint">{{ activeHint(engineOptions, player.playbackEngine) }}</p>

          <p v-if="isAppleTrack" class="note" role="status">
            {{ t("settings.audio.engine.appleWebOnly") }}
          </p>
          <p v-if="engineMessage" class="note" :class="{ error: player.engineSwitch.phase === 'failed' }" role="status">
            {{ engineMessage }}
          </p>
          <p class="note">{{ t("settings.audio.engine.switchNote") }}</p>
        </AudioModule>

        <AudioModule
          id="setting-normalization"
          style="--i: 2"
          :title="t('settings.audio.normalization.title')"
          :description="t('settings.audio.normalization.description')"
        >
          <template #actions>
            <ToggleSwitch
              labelledby="norm-toggle-label"
              :modelValue="player.normalizationEnabled"
              @update:modelValue="player.setNormalizationEnabled"
            />
          </template>
          <span id="norm-toggle-label" class="sr-only">{{ t("settings.audio.normalization.enable") }}</span>
          <p class="note flush">
            {{ t(player.playbackEngine === "native" ? "settings.audio.normalization.modeNative" : "settings.audio.normalization.modeWeb") }}
          </p>
        </AudioModule>

        </div>

        <AudioModule
          id="setting-output"
          style="--i: 3"
          :title="t('settings.audio.devices.title')"
          :description="t('settings.audio.devices.description')"
          :readout="outputReadout"
        >
          <div class="out-grid" :class="{ two: player.playbackEngine === 'native' }">
          <div class="out-devices">
          <p v-if="player.outputDevicesStatus === 'loading' && !player.outputDevices.length" class="note flush" role="status">
            {{ t("settings.audio.devices.loading") }}
          </p>

          <div v-else-if="player.outputDevicesStatus === 'error'" class="note error flush" role="alert">
            {{ t("settings.audio.devices.listFailed") }}
            <BaseButton size="sm" variant="ghost" @click="player.refreshOutputDevices()">
              {{ t("settings.audio.devices.retry") }}
            </BaseButton>
          </div>

          <template v-else>
            <div v-if="needsLabels" class="permission">
              <p class="note flush">{{ t("settings.audio.devices.permissionHint") }}</p>
              <BaseButton size="sm" @click="player.requestDeviceLabelsPermission()">
                {{ t("settings.audio.devices.grantPermission") }}
              </BaseButton>
            </div>
            <p v-if="player.deviceLabelsDenied" class="note flush" role="status">
              {{ t("settings.audio.devices.permissionDenied") }}
            </p>

            <OptionList
              :model-value="player.outputDeviceId"
              variant="list"
              :options="deviceOptions"
              :aria-label="t('settings.audio.devices.groupLabel')"
              @update:model-value="(v) => player.setOutputDevice(v)"
            />

            <p v-if="!player.outputDevices.length && player.outputDevicesStatus === 'ready'" class="note">
              {{ t("settings.audio.devices.empty") }}
            </p>
            <p v-if="savedDeviceMissing" class="note" role="status">{{ t("settings.audio.devices.unavailableNote") }}</p>
          </template>

          </div>

          <div v-if="player.playbackEngine === 'native'" class="out-mode">
            <OptionList
              class="mode-list"
              variant="segmented"
              :model-value="player.outputMode"
              :options="modeOptions"
              :aria-label="t('settings.audio.outputMode.groupLabel')"
              @update:model-value="(v) => player.setOutputMode(v)"
            />
            <p class="hint">{{ activeHint(modeOptions, player.outputMode) }}</p>

            <div v-if="player.outputMode === 'exclusive'" class="row">
              <span id="bit-perfect-label">{{ t("settings.audio.outputMode.bitPerfect") }}</span>
              <ToggleSwitch
                labelledby="bit-perfect-label"
                :modelValue="player.bitPerfect"
                @update:modelValue="(v) => player.setBitPerfect(v)"
              />
            </div>
            <p v-if="player.outputMode === 'exclusive' && player.bitPerfect" class="note flush">
              {{ t("settings.audio.outputMode.bitPerfectNote") }}
            </p>
            <template v-if="player.engineFeatures.phase4 && player.outputMode === 'exclusive'">
              <div class="row">
                <span id="dop-label">{{ t("settings.audio.outputMode.dop") }}</span>
                <ToggleSwitch labelledby="dop-label" :modelValue="player.dop" @update:modelValue="(v) => player.setDop(v)" />
              </div>
              <p class="note flush">{{ t("settings.audio.outputMode.dopNote") }}</p>
            </template>
            <p v-if="selectedDeviceNoExclusive" class="note" role="status">
              {{ t("settings.audio.outputMode.deviceNoExclusive") }}
            </p>
            <p v-if="player.streamOnWebBackend" class="note" role="status">
              {{ t("settings.audio.outputMode.appleOnMixer") }}
            </p>
            <p v-if="outputLine" class="note output-line" role="status">{{ outputLine }}</p>
            <p v-if="player.outputInfo?.fallbackReason" class="note warn" role="status">
              {{ t("settings.audio.outputMode.fallback", { reason: player.outputInfo.fallbackReason }) }}
            </p>
            <p v-else-if="player.outputInfo?.converting" class="note" role="status">
              {{ t("settings.audio.outputMode.converting") }}
            </p>
          </div>
          </div>

          <p v-if="player.outputDeviceError" class="note error" role="alert">
            {{ t("settings.audio.devices.switchFailed", { error: player.outputDeviceError }) }}
          </p>
          <p v-else-if="activeDeviceName" class="note" role="status">
            {{ t("settings.audio.devices.playingThrough", { name: activeDeviceName }) }}
          </p>
        </AudioModule>
      </div>

        <AudioModule
          id="setting-equalizer"
          style="--i: 3"
          :title="t('settings.audio.equalizer.title')"
          :description="t('settings.audio.equalizer.description')"
          :readout="eqReadout"
        >
          <template #actions>
            <span class="head-toggle">
              <span id="eq-toggle-label" class="sr-only">{{ t("settings.audio.equalizer.enable") }}</span>
              <ToggleSwitch
                labelledby="eq-toggle-label"
                :modelValue="player.eqEnabled"
                @update:modelValue="player.setEQEnabled"
              />
            </span>
          </template>

          <p v-if="player.eqEnabled" class="note flush">{{ t("settings.audio.equalizer.altersSignal") }}</p>
          <p v-if="clipRisk" class="note warn" role="status">{{ t("settings.audio.equalizer.clipWarning") }}</p>

          <EqualizerPanel
            :bands="player.eqBands"
            :preset="player.eqPreset"
            :enabled="player.eqEnabled"
            :user-presets="userPresetNames"
            @update-band="(i, v) => player.setEQBand(i, v)"
            @update-preset="(name) => player.applyEQPreset(name)"
          />

          <div class="actions">
            <BaseButton size="sm" variant="secondary" :disabled="!canSavePreset" @click="presetFull = false; presetDialog = 'save'">
              <BookmarkPlus :size="14" aria-hidden="true" />
              {{ t("settings.audio.equalizer.savePreset") }}
            </BaseButton>
            <BaseButton v-if="isUserPreset" size="sm" variant="ghost" @click="presetDialog = 'delete'">
              <Trash2 :size="14" aria-hidden="true" />
              {{ t("settings.audio.equalizer.deletePreset") }}
            </BaseButton>
            <span class="actions-spacer"></span>
            <BaseButton size="sm" variant="ghost" :disabled="!canResetEq" @click="player.applyEQPreset('Flat')">
              <RotateCcw :size="14" aria-hidden="true" />
              {{ t("settings.audio.equalizer.reset") }}
            </BaseButton>
          </div>

          <p v-if="presetLimitNote" class="note" role="status">
            {{ t("settings.audio.equalizer.presetLimit", { max: MAX_USER_PRESETS }) }}
          </p>

          <PromptDialog
            :open="!!presetDialog"
            :title="presetDialog === 'delete' ? t('settings.audio.equalizer.deleteTitle', { name: player.eqPreset }) : t('settings.audio.equalizer.saveTitle')"
            :message="presetDialog === 'delete' ? t('settings.audio.equalizer.deleteMessage') : ''"
            :label="presetDialog === 'delete' ? '' : t('settings.audio.equalizer.saveLabel')"
            :initial="isUserPreset ? player.eqPreset : ''"
            :confirm-label="presetDialog === 'delete' ? t('settings.audio.equalizer.deleteConfirm') : t('settings.audio.equalizer.saveConfirm')"
            :cancel-label="t('settings.audio.equalizer.cancel')"
            :danger="presetDialog === 'delete'"
            @confirm="onPresetDialog"
            @cancel="presetDialog = null"
          />
        </AudioModule>

        <AudioModule
          v-if="loudness.engineSupported"
          id="setting-loudness"
          style="--i: 5"
          :title="t('settings.audio.loudness.title')"
          :description="t('settings.audio.loudness.description')"
          :readout="loudnessReadout"
        >
          <div class="loud-grid">
          <div class="loud-info">
          <div v-if="loudness.library.total > 0" class="coverage" aria-hidden="true">
            <span class="coverage-fill" :style="{ transform: `scaleX(${coveragePct})` }"></span>
          </div>
          <p class="summary">{{ loudnessSummary }}</p>
          <p v-if="!loudnessUsed && loudness.library.scanned > 0" class="note flush">
            {{ t("settings.audio.loudness.inactive") }}
          </p>
          </div>

          <div v-if="loudness.running || loudness.installing" class="loudness-progress" role="status">
            <div
              class="loudness-bar"
              role="progressbar"
              :aria-valuenow="loudnessBarPct"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuetext="loudnessProgressText"
            >
              <div class="loudness-bar-fill" :style="{ transform: `scaleX(${loudnessBarPct / 100})` }"></div>
            </div>
            <p class="note">{{ loudnessProgressText }}</p>
          </div>

          <p v-if="loudnessError" class="note error" role="alert">{{ loudnessError }}</p>

          <div v-if="confirmingReset" class="actions" role="alert">
            <span class="confirm-text">{{ t("settings.audio.loudness.confirmReset") }}</span>
            <BaseButton size="sm" variant="danger" @click="doReset">{{ t("settings.audio.loudness.confirmYes") }}</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="confirmingReset = false">{{ t("settings.audio.loudness.confirmNo") }}</BaseButton>
          </div>
          <div v-else class="actions loudness-actions">
            <BaseButton v-if="loudness.running" variant="secondary" :disabled="loudness.scan.phase === 'stopping'" @click="loudness.cancel()">
              {{ loudness.scan.phase === "stopping" ? t("settings.audio.loudness.stopping") : t("settings.audio.loudness.stop") }}
            </BaseButton>
            <BaseButton v-else variant="primary" :loading="loudness.installing" @click="loudness.start()">
              {{ loudnessStartLabel }}
            </BaseButton>
            <BaseButton variant="ghost" :disabled="loudness.busy || loudness.library.scanned === 0" @click="confirmingReset = true">
              {{ t("settings.audio.loudness.reset") }}
            </BaseButton>
          </div>
          </div>
          <p class="note">{{ t("settings.audio.loudness.note") }}</p>
        </AudioModule>
    </div>
  </SettingsSection>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue"
import { RotateCcw, BookmarkPlus, Trash2 } from "@lucide/vue"
import { MAX_USER_PRESETS } from "../../utils/eqPresets.js"
import { usePlayerStore } from "../../store/player.js"
import { useLoudnessStore } from "../../store/loudness.js"
import SettingsSection from "../ui/SettingsSection.vue"
import AudioModule from "./AudioModule.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"
import PromptDialog from "../ui/PromptDialog.vue"
import OptionList from "../ui/OptionList.vue"
import EqualizerPanel from "../EqualizerPanel.vue"
import SignalPathCard from "./SignalPathCard.vue"

const { t } = useI18n()
const player = usePlayerStore()
const loudness = useLoudnessStore()

const confirmingReset = ref(false)

onMounted(() => {
  loudness.subscribe()
  loudness.refresh().catch(() => {})
  player.refreshOutputDevices()
})
onBeforeUnmount(() => loudness.unsubscribe())

// The device list is engine-specific, so reload it when the engine changes.
watch(() => player.playbackEngine, () => player.refreshOutputDevices())

// ---- engine -----------------------------------------------------------------

const switching = computed(() => ["installing", "starting"].includes(player.engineSwitch.phase))
const isAppleTrack = computed(
  () =>
    player.currentTrack?.source === "apple" ||
    (typeof player.currentTrack?.file_path === "string" &&
      player.currentTrack.file_path.startsWith("apple://"))
)

const engineOptions = computed(() => [
  { value: "web", label: t("settings.audio.engine.web"), hint: t("settings.audio.engine.webHint") },
  {
    value: "native",
    label: t("settings.audio.engine.native"),
    badge: t("settings.audio.engine.experimental"),
    hint: t("settings.audio.engine.nativeHint"),
    disabled: isAppleTrack.value,
  },
])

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

// ---- output device ----------------------------------------------------------

const hasDeviceLabels = computed(() => player.outputDevices.some((d) => d.label))
const needsLabels = computed(
  () => player.playbackEngine === "web" && player.outputDevices.length > 0 && !hasDeviceLabels.value,
)

const savedDeviceMissing = computed(
  () => !!player.outputDeviceId && !player.outputDevices.some((d) => d.deviceId === player.outputDeviceId),
)

const deviceOptions = computed(() => {
  const opts = [{ value: "", label: t("settings.audio.devices.systemDefault") }]
  for (const d of player.outputDevices) {
    opts.push({
      value: d.deviceId,
      label: d.label || t("settings.audio.devices.unnamedDevice"),
      badge: d.isDefault ? t("settings.audio.devices.defaultBadge") : "",
    })
  }
  if (savedDeviceMissing.value) {
    opts.push({
      value: player.outputDeviceId,
      label: t("settings.audio.devices.unavailable", { name: t("settings.audio.devices.unnamedDevice") }),
      unavailable: true,
    })
  }
  return opts
})

const activeDeviceName = computed(() => {
  if (savedDeviceMissing.value) return ""
  const opt = deviceOptions.value.find((o) => o.value === player.outputDeviceId)
  return opt?.label || ""
})

// ---- exclusive / bit-perfect (native engine) ----------------------------------

const modeOptions = computed(() => [
  {
    value: "shared",
    label: t("settings.audio.outputMode.shared"),
    hint: t("settings.audio.outputMode.sharedHint"),
  },
  {
    value: "exclusive",
    label: t("settings.audio.outputMode.exclusive"),
    hint: t("settings.audio.outputMode.exclusiveHint"),
  },
])

// The chosen device says it takes no exclusive access (null = unknown, so no claim).
const selectedDeviceNoExclusive = computed(() => {
  if (player.outputMode !== "exclusive") return false
  const device = player.outputDevices.find((d) =>
    player.outputDeviceId ? d.deviceId === player.outputDeviceId : d.isDefault,
  )
  return device?.exclusive === false
})

// "Output: 96 kHz / 24-bit / exclusive" for what the engine actually opened.
const outputLine = computed(() => {
  const info = player.outputInfo
  if (!info || !info.sampleRate) return ""
  const rate = `${+(info.sampleRate / 1000).toFixed(1)} kHz`
  const depth = info.float ? "32-bit float" : `${info.bitDepth}-bit`
  const mode = t(info.mode === "exclusive" ? "signal.exclusive" : "signal.shared").toLowerCase()
  const line = `${rate} / ${depth} / ${mode}`
  if (info.dop) return t("settings.audio.outputMode.lineDop", { line })
  return t(info.bitPerfect ? "settings.audio.outputMode.lineBitPerfect" : "settings.audio.outputMode.line", { line })
})

// ---- equalizer --------------------------------------------------------------

const clipRisk = computed(() => player.eqEnabled && player.eqBands.some((b) => b > 0))
const presetDialog = ref(null) // "save" | "delete" | null
const userPresetNames = computed(() => Object.keys(player.eqUserPresets))
const isUserPreset = computed(() => player.eqPreset in player.eqUserPresets)
// Nothing to save while the curve is a stock preset or already saved as it is.
const atPresetLimit = computed(() => userPresetNames.value.length >= MAX_USER_PRESETS)
const presetFull = ref(false)
const presetLimitNote = computed(() => presetFull.value || (atPresetLimit.value && !isUserPreset.value && player.eqPreset === "Custom"))
const canSavePreset = computed(() => {
  if (isUserPreset.value) return player.eqBands.some((b, i) => b !== player.eqUserPresets[player.eqPreset][i])
  return player.eqPreset === "Custom" && !atPresetLimit.value
})

function onPresetDialog(name) {
  const mode = presetDialog.value
  presetDialog.value = null
  if (mode === "delete") player.deleteEQPreset(player.eqPreset)
  else if (mode === "save") presetFull.value = !player.saveEQPreset(name) && !!name
}

const canResetEq = computed(() => player.eqBands.some((b) => b !== 0) || player.eqPreset !== "Flat")

// ---- loudness ---------------------------------------------------------------

const loudnessUsed = computed(() => player.playbackEngine === "native" && player.normalizationEnabled)

const loudnessSummary = computed(() => {
  const { total, scanned } = loudness.library
  if (total === 0) return t("settings.audio.loudness.emptyLibrary")
  if (loudness.scan.phase === "done" && scanned >= total) return t("settings.audio.loudness.allDone", { total }, total)
  return t("settings.audio.loudness.summary", { scanned, total }, total)
})

const loudnessBarPct = computed(() => (loudness.installing ? (loudness.installPct ?? 0) : loudness.pct))

const loudnessProgressText = computed(() => {
  if (loudness.installing) return t("settings.audio.loudness.installing", { pct: loudness.installPct ?? 0 })
  const { done, total, title } = loudness.scan
  const base = t("settings.audio.loudness.progress", { done, total })
  return title ? `${base}: ${title}` : base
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

// ---- header readouts and small derived bits -----------------------------------

const activeHint = (opts, value) => opts.find((o) => o.value === value)?.hint || ""

const engineReadout = computed(() =>
  player.playbackEngine === "native" && player.engineInfo?.version ? `v${player.engineInfo.version}` : "",
)

const outputReadout = computed(() => {
  const info = player.playbackEngine === "native" ? player.outputInfo : null
  if (!info?.sampleRate) return ""
  return `${+(info.sampleRate / 1000).toFixed(1)} kHz · ${info.float ? "32-bit float" : `${info.bitDepth}-bit`}`
})

const eqReadout = computed(() => {
  if (!player.eqEnabled) return ""
  return isUserPreset.value ? player.eqPreset : t(`settings.audio.equalizer.presets.${player.eqPreset}`)
})

const loudnessReadout = computed(() =>
  loudness.library.total > 0 ? `${loudness.library.scanned} / ${loudness.library.total}` : "",
)
const coveragePct = computed(() =>
  loudness.library.total > 0 ? Math.min(1, loudness.library.scanned / loudness.library.total) : 0,
)

function doReset() {
  confirmingReset.value = false
  loudness.reset()
}
</script>

<style scoped>
/* The rack: signal path on top as the hero, instruments in two columns below. */
.audio-panel.settings-section {
  max-width: 1280px;
  container-type: inline-size;
}

.hero-slot {
  margin-bottom: var(--space-4);
}

.rack {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

/* engine beside the output: the chain from decoder to DAC */
.row-a {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 8fr);
  gap: var(--space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
}

.loud-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3) var(--space-6);
}
.loud-grid > .loudness-progress,
.loud-grid > .note {
  grid-column: 1 / -1;
}
.loud-grid .actions {
  margin-top: 0;
  justify-content: flex-end;
}

.out-grid {
  display: grid;
  gap: var(--space-6);
}
.out-grid.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.out-devices,
.out-mode {
  min-width: 0;
}

@container (max-width: 1100px) {
  .row-a {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 760px) {
  .out-grid.two,
  .loud-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .out-grid {
    gap: var(--space-5);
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

.hint {
  margin: var(--space-3) 0 0;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}

.note {
  margin: var(--space-3) 0 0;
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--text-tertiary);
  overflow-wrap: anywhere;
}
.note.flush {
  margin-top: 0;
}
.note.output-line {
  font-family: var(--font-mono);
  color: var(--text-secondary);
}
.note.error {
  color: var(--danger);
}
.note.warn {
  color: var(--meter-mid);
}

.out-mode .row:first-of-type {
  margin-top: var(--space-4);
}

/* switch rows sit on a hairline, label left, switch right */
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
.row + .note {
  margin-top: var(--space-2);
}

.permission {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.permission .note {
  flex: 1 1 28ch;
}

.head-toggle {
  display: inline-flex;
}

.summary {
  margin: var(--space-3) 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

/* how much of the library has been measured */
.coverage {
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  overflow: hidden;
}
.coverage-fill {
  display: block;
  height: 100%;
  width: 100%;
  border-radius: inherit;
  background: var(--meter-low);
  transform-origin: left center;
  transition: transform var(--dur-slow) var(--ease-out);
}

.loudness-progress {
  margin-top: var(--space-3);
}
.loudness-bar {
  height: 6px;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  overflow: hidden;
}
.loudness-bar-fill {
  height: 100%;
  width: 100%;
  background: var(--accent);
  border-radius: inherit;
  transform-origin: left center;
  transition: transform var(--dur-base) var(--ease-out);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-4);
}
.actions-spacer {
  flex: 1;
}
.confirm-text {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
</style>
