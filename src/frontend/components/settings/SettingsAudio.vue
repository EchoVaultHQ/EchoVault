<template>
  <SettingsSection :title="t('settings.audio.title')" :description="t('settings.audio.description')">
    <SignalPathCard />

    <SettingCard
      id="setting-engine"
      :title="t('settings.audio.engine.title')"
      :description="t('settings.audio.engine.description')"
    >
      <template #icon><Cpu :size="22" /></template>

      <OptionList
        :model-value="player.playbackEngine"
        :options="engineOptions"
        :disabled="switching"
        :aria-label="t('settings.audio.engine.groupLabel')"
        @update:model-value="(v) => player.setPlaybackEngine(v)"
      />

      <p v-if="isAppleTrack" class="note" role="status">
        {{ t("settings.audio.engine.appleWebOnly") }}
      </p>
      <p v-if="engineMessage" class="note" :class="{ error: player.engineSwitch.phase === 'failed' }" role="status">
        {{ engineMessage }}
      </p>
      <p class="note">{{ t("settings.audio.engine.switchNote") }}</p>
    </SettingCard>

    <SettingCard
      id="setting-output"
      :title="t('settings.audio.devices.title')"
      :description="t('settings.audio.devices.description')"
    >
      <template #icon><Headphones :size="22" /></template>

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

        <OptionList
          :model-value="player.outputDeviceId"
          :options="deviceOptions"
          :aria-label="t('settings.audio.devices.groupLabel')"
          @update:model-value="(v) => player.setOutputDevice(v)"
        />

        <p v-if="!player.outputDevices.length && player.outputDevicesStatus === 'ready'" class="note">
          {{ t("settings.audio.devices.empty") }}
        </p>
        <p v-if="savedDeviceMissing" class="note" role="status">{{ t("settings.audio.devices.unavailableNote") }}</p>
      </template>

      <template v-if="player.playbackEngine === 'native'">
        <OptionList
          class="mode-list"
          :model-value="player.outputMode"
          :options="modeOptions"
          :aria-label="t('settings.audio.outputMode.groupLabel')"
          @update:model-value="(v) => player.setOutputMode(v)"
        />
        <div v-if="player.outputMode === 'exclusive'" class="row mode-row">
          <span id="bit-perfect-label">{{ t("settings.audio.outputMode.bitPerfect") }}</span>
          <ToggleSwitch
            labelledby="bit-perfect-label"
            :modelValue="player.bitPerfect"
            @update:modelValue="(v) => player.setBitPerfect(v)"
          />
        </div>
        <p v-if="player.outputMode === 'exclusive' && player.bitPerfect" class="note">
          {{ t("settings.audio.outputMode.bitPerfectNote") }}
        </p>
        <template v-if="player.engineFeatures.phase4 && player.outputMode === 'exclusive'">
          <div class="row mode-row">
            <span id="dop-label">{{ t("settings.audio.outputMode.dop") }}</span>
            <ToggleSwitch labelledby="dop-label" :modelValue="player.dop" @update:modelValue="(v) => player.setDop(v)" />
          </div>
          <p class="note">{{ t("settings.audio.outputMode.dopNote") }}</p>
        </template>
        <div v-if="player.engineFeatures.phase4" class="row mode-row">
          <span id="spectrum-label">{{ t("settings.audio.outputMode.spectrum") }}</span>
          <ToggleSwitch
            labelledby="spectrum-label"
            :modelValue="player.showSpectrum"
            @update:modelValue="(v) => player.setShowSpectrum(v)"
          />
        </div>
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
      </template>

      <p v-if="player.outputDeviceError" class="note error" role="alert">
        {{ t("settings.audio.devices.switchFailed", { error: player.outputDeviceError }) }}
      </p>
      <p v-else-if="activeDeviceName" class="note" role="status">
        {{ t("settings.audio.devices.playingThrough", { name: activeDeviceName }) }}
      </p>
    </SettingCard>

    <SettingCard
      id="setting-equalizer"
      :title="t('settings.audio.equalizer.title')"
      :description="t('settings.audio.equalizer.description')"
    >
      <template #icon><SlidersHorizontal :size="22" /></template>

      <div class="row">
        <span id="eq-toggle-label">{{ t("settings.audio.equalizer.enable") }}</span>
        <ToggleSwitch
          labelledby="eq-toggle-label"
          :modelValue="player.eqEnabled"
          @update:modelValue="player.setEQEnabled"
        />
      </div>
      <p v-if="player.eqEnabled" class="note">{{ t("settings.audio.equalizer.altersSignal") }}</p>
      <p v-if="clipRisk" class="note warn" role="status">{{ t("settings.audio.equalizer.clipWarning") }}</p>

      <EqualizerPanel
        :bands="player.eqBands"
        :preset="player.eqPreset"
        :enabled="player.eqEnabled"
        @update-band="(i, v) => player.setEQBand(i, v)"
        @update-preset="(name) => player.applyEQPreset(name)"
      />

      <div class="actions">
        <BaseButton size="sm" variant="ghost" :disabled="!canResetEq" @click="player.applyEQPreset('Flat')">
          <RotateCcw :size="14" aria-hidden="true" />
          {{ t("settings.audio.equalizer.reset") }}
        </BaseButton>
      </div>
    </SettingCard>

    <SettingCard
      id="setting-normalization"
      :title="t('settings.audio.normalization.title')"
      :description="t('settings.audio.normalization.description')"
    >
      <template #icon><Volume2 :size="22" /></template>

      <div class="row">
        <span id="norm-toggle-label">{{ t("settings.audio.normalization.enable") }}</span>
        <ToggleSwitch
          labelledby="norm-toggle-label"
          :modelValue="player.normalizationEnabled"
          @update:modelValue="player.setNormalizationEnabled"
        />
      </div>
      <p class="note">
        {{ t(player.playbackEngine === "native" ? "settings.audio.normalization.modeNative" : "settings.audio.normalization.modeWeb") }}
      </p>
    </SettingCard>

    <SettingCard
      v-if="loudness.engineSupported"
      id="setting-loudness"
      :title="t('settings.audio.loudness.title')"
      :description="t('settings.audio.loudness.description')"
    >
      <template #icon><AudioLines :size="22" /></template>

      <p class="summary">{{ loudnessSummary }}</p>
      <p v-if="!loudnessUsed && loudness.library.scanned > 0" class="note">
        {{ t("settings.audio.loudness.inactive") }}
      </p>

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
      <p class="note">{{ t("settings.audio.loudness.note") }}</p>
    </SettingCard>
  </SettingsSection>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue"
import { SlidersHorizontal, Volume2, Cpu, AudioLines, Headphones, RotateCcw } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import { useLoudnessStore } from "../../store/loudness.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"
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

function doReset() {
  confirmingReset.value = false
  loudness.reset()
}
</script>

<style scoped>
.note {
  margin: var(--space-3) 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.note.error {
  color: var(--danger);
}

.note.warn {
  color: var(--text-primary);
}

.mode-list {
  margin-top: var(--space-4);
}

.mode-row {
  margin-top: var(--space-3);
}

.permission {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.permission .note {
  margin: 0;
  flex: 1 1 28ch;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  font-size: var(--font-size-base);
  color: var(--text-primary);
}

.summary {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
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

.confirm-text {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
</style>
