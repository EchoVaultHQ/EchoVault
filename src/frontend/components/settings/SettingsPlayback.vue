<template>
  <SettingsSection :title="t('settings.audio.title')" :description="t('settings.audio.description')">
    <template v-if="view">
      <BackLink ref="backEl" @click="show('')">{{ t("settings.audio.title") }}</BackLink>
      <SignalPathCard v-if="view === 'signal-path'" />

      <SettingCard
        v-else
        id="setting-equalizer"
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

        <p v-if="player.appleEncrypted" class="note flush" role="status">{{ t("settings.audio.equalizer.notOnApple") }}</p>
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
      </SettingCard>
    </template>

    <template v-else>
      <SettingCard :title="t('settings.audio.groups.output')">
        <SettingRow id="setting-output" :title="t('settings.audio.devices.title')">
          <Select
            v-if="player.outputDevicesStatus !== 'error'"
            class="device-select"
            :model-value="player.outputDeviceId"
            :options="deviceOptions"
            :aria-label="t('settings.audio.devices.groupLabel')"
            @update:model-value="(v) => player.setOutputDevice(v)"
          />
          <template #below>
            <p v-if="player.outputDevicesStatus === 'loading' && !player.outputDevices.length" class="note" role="status">
              {{ t("settings.audio.devices.loading") }}
            </p>
            <div v-else-if="player.outputDevicesStatus === 'error'" class="note error" role="alert">
              {{ t("settings.audio.devices.listFailed") }}
              <BaseButton size="sm" variant="ghost" @click="player.refreshOutputDevices()">
                {{ t("settings.audio.devices.retry") }}
              </BaseButton>
            </div>
            <template v-else>
              <div v-if="needsLabels" class="permission">
                <p class="note">{{ t("settings.audio.devices.permissionHint") }}</p>
                <BaseButton size="sm" @click="player.requestDeviceLabelsPermission()">
                  {{ t("settings.audio.devices.grantPermission") }}
                </BaseButton>
              </div>
              <p v-if="player.deviceLabelsDenied" class="note" role="status">
                {{ t("settings.audio.devices.permissionDenied") }}
              </p>
              <p v-if="!player.outputDevices.length && player.outputDevicesStatus === 'ready'" class="note">
                {{ t("settings.audio.devices.empty") }}
              </p>
              <p v-if="savedDeviceMissing" class="note" role="status">{{ t("settings.audio.devices.unavailableNote") }}</p>
            </template>
            <p v-if="player.outputDeviceError" class="note error" role="alert">
              {{ t("settings.audio.devices.switchFailed", { error: player.outputDeviceError }) }}
            </p>
          </template>
        </SettingRow>

        <SettingRow id="setting-engine" :title="t('settings.audio.engine.title')" :hint="activeHint(engineOptions, activeEngine)">
          <OptionList
            class="compact"
            :model-value="activeEngine"
            variant="segmented"
            :options="engineOptions"
            :disabled="switching"
            :aria-label="t('settings.audio.engine.groupLabel')"
            @update:model-value="chooseEngine"
          />
          <template #below>
            <p v-if="webOnly" class="note" role="status">{{ t(`settings.audio.engine.${isAppleTrack ? "apple" : isYouTubeTrack ? "youtube" : "server"}WebOnly`) }}</p>
            <p v-if="engineMessage" class="note" :class="{ error: player.engineSwitch.phase === 'failed' }" role="status">
              {{ engineMessage }}
            </p>
          </template>
        </SettingRow>

        <template v-if="activeEngine === 'native'">
          <SettingRow :title="t('settings.audio.outputMode.title')" :hint="activeHint(modeOptions, player.outputMode)">
            <OptionList
              class="compact"
              variant="segmented"
              :model-value="player.outputMode"
              :options="modeOptions"
              :aria-label="t('settings.audio.outputMode.groupLabel')"
              @update:model-value="(v) => player.setOutputMode(v)"
            />
            <template #below>
              <p v-if="selectedDeviceNoExclusive" class="note" role="status">
                {{ t("settings.audio.outputMode.deviceNoExclusive") }}
              </p>
              <p v-if="outputLine" class="note output-line" role="status">{{ outputLine }}</p>
              <p v-if="player.outputInfo?.fallbackReason" class="note warn" role="status">
                {{ t("settings.audio.outputMode.fallback", { reason: player.outputInfo.fallbackReason }) }}
              </p>
              <p v-else-if="player.outputInfo?.converting" class="note" role="status">
                {{ t("settings.audio.outputMode.converting") }}
              </p>
            </template>
          </SettingRow>
          <template v-if="player.outputMode === 'exclusive'">
            <SettingRow
              title-id="bit-perfect-label"
              :title="t('settings.audio.outputMode.bitPerfect')"
              :hint="player.bitPerfect ? t('settings.audio.outputMode.bitPerfectNote') : ''"
            >
              <ToggleSwitch labelledby="bit-perfect-label" :modelValue="player.bitPerfect" @update:modelValue="(v) => player.setBitPerfect(v)" />
            </SettingRow>
            <SettingRow
              v-if="player.engineFeatures.phase4"
              title-id="dop-label"
              :title="t('settings.audio.outputMode.dop')"
              :hint="t('settings.audio.outputMode.dopNote')"
            >
              <ToggleSwitch labelledby="dop-label" :modelValue="player.dop" @update:modelValue="(v) => player.setDop(v)" />
            </SettingRow>
          </template>
        </template>
      </SettingCard>

      <SettingCard :title="t('settings.audio.groups.sound')">
        <SettingRow
          id="setting-normalization"
          title-id="norm-toggle-label"
          :title="t('settings.audio.normalization.title')"
          :hint="t(activeEngine === 'native' ? 'settings.audio.normalization.modeNative' : 'settings.audio.normalization.modeWeb')"
        >
          <ToggleSwitch
            labelledby="norm-toggle-label"
            :modelValue="player.normalizationEnabled"
            @update:modelValue="player.setNormalizationEnabled"
          />
        </SettingRow>

        <SettingRow drill data-view="equalizer" :title="t('settings.audio.equalizer.title')" @click="show('equalizer')">
          {{ player.eqEnabled ? eqReadout : t("settings.audio.equalizer.off") }}
        </SettingRow>

        <SettingRow v-if="loudness.engineSupported" id="setting-loudness" class="card" :title="t('settings.audio.loudness.title')" :hint="loudnessSummary">
          <span v-if="!confirmingReset" class="loudness-actions">
            <BaseButton v-if="loudness.running" size="sm" variant="secondary" :disabled="loudness.scan.phase === 'stopping'" @click="loudness.cancel()">
              {{ loudness.scan.phase === "stopping" ? t("settings.audio.loudness.stopping") : t("settings.audio.loudness.stop") }}
            </BaseButton>
            <BaseButton v-else size="sm" variant="secondary" :loading="loudness.installing" @click="loudness.start()">
              {{ loudnessStartLabel }}
            </BaseButton>
            <BaseButton size="sm" variant="ghost" :disabled="loudness.busy || loudness.library.scanned === 0" @click="confirmingReset = true">
              {{ t("settings.audio.loudness.reset") }}
            </BaseButton>
          </span>
          <template #below>
            <div v-if="loudness.running" class="loudness-progress" role="status">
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
            <p v-if="!loudnessUsed && loudness.library.scanned > 0" class="note">
              {{ t("settings.audio.loudness.inactive") }}
            </p>
          </template>
        </SettingRow>
      </SettingCard>

      <SettingCard :title="t('settings.audio.signalPath.title')">
        <SettingRow
          drill
          data-view="signal-path"
          :title="t('settings.audio.signalPath.open')"
          :hint="t('settings.audio.signalPath.description')"
          @click="show('signal-path')"
        />
      </SettingCard>
    </template>
  </SettingsSection>
</template>

<script setup>
import { isServerPath, isYouTubePath } from "../../utils/sourcePath.js"
import { useI18n } from "vue-i18n"
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue"
import { RotateCcw, BookmarkPlus, Trash2 } from "@lucide/vue"
import { MAX_USER_PRESETS } from "../../utils/eqPresets.js"
import { usePlayerStore } from "../../store/player.js"
import { useLoudnessStore } from "../../store/loudness.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"
import PromptDialog from "../ui/PromptDialog.vue"
import OptionList from "../ui/OptionList.vue"
import SettingRow from "../ui/SettingRow.vue"
import Select from "../ui/Select.vue"
import BackLink from "../ui/BackLink.vue"
import { useSubView } from "./useSubView.js"
import EqualizerPanel from "../EqualizerPanel.vue"
import SignalPathCard from "./SignalPathCard.vue"

const { t } = useI18n()
const player = usePlayerStore()
const loudness = useLoudnessStore()
const { view, show, backEl } = useSubView()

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

const switching = computed(() => player.engineSwitch.phase === "starting")
const isAppleTrack = computed(
  () =>
    player.currentTrack?.source === "apple" ||
    (typeof player.currentTrack?.file_path === "string" &&
      player.currentTrack.file_path.startsWith("apple://"))
)

// What is making the sound now. Apple tracks always play through Chromium; the
// saved choice stays and takes over again on the next local track.
const isServerTrack = computed(() => isServerPath(player.currentTrack?.file_path))
const isYouTubeTrack = computed(() => isYouTubePath(player.currentTrack?.file_path))
const webOnly = computed(() => isAppleTrack.value || isServerTrack.value || isYouTubeTrack.value)
const activeEngine = computed(() => (webOnly.value ? "web" : player.playbackEngine))
function chooseEngine(mode) {
  if (!webOnly.value) player.setPlaybackEngine(mode)
}

const engineOptions = computed(() => [
  { value: "web", label: t("settings.audio.engine.web"), hint: t("settings.audio.engine.webHint") },
  {
    value: "native",
    label: t("settings.audio.engine.native"),
    badge: t("settings.audio.engine.experimental"),
    hint: t("settings.audio.engine.nativeHint"),
    disabled: webOnly.value,
  },
])

const engineMessage = computed(() => {
  const { phase, error } = player.engineSwitch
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
      label: `${d.label || t("settings.audio.devices.unnamedDevice")}${d.isDefault ? ` (${t("settings.audio.devices.defaultBadge")})` : ""}`,
          })
  }
  if (savedDeviceMissing.value) {
    opts.push({
      value: player.outputDeviceId,
      label: t("settings.audio.devices.unavailable", { name: t("settings.audio.devices.unnamedDevice") }),
    })
  }
  return opts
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

const loudnessBarPct = computed(() => loudness.pct)

const loudnessProgressText = computed(() => {
  const { done, total, title } = loudness.scan
  const base = t("settings.audio.loudness.progress", { done, total })
  return title ? `${base}: ${title}` : base
})

const loudnessStartLabel = computed(() => {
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

const eqReadout = computed(() => {
  if (!player.eqEnabled) return ""
  return isUserPreset.value ? player.eqPreset : t(`settings.audio.equalizer.presets.${player.eqPreset}`)
})

function doReset() {
  confirmingReset.value = false
  loudness.reset()
}
</script>

<style scoped>
.note {
  display: block;
  margin: var(--space-2) 0 0;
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

.device-select {
  max-width: 16rem;
}

/* the segmented choice sized to its words, not to the column */
.compact.option-list {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr; /* equal halves: the sliding highlight assumes them */
  width: max-content;
  max-width: 100%;
}
.compact :deep(.option-row) {
  padding: var(--space-1) var(--space-3);
  white-space: nowrap;
}
.compact :deep(.option-label) {
  font-size: var(--font-size-sm);
}

.permission {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.permission .note {
  flex: 1 1 28ch;
}

.head-toggle,
.loudness-actions {
  display: inline-flex;
  gap: var(--space-2);
}

.loudness-progress {
  display: block;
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
  margin-top: var(--space-3);
}
.actions-spacer {
  flex: 1;
}
.confirm-text {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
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
