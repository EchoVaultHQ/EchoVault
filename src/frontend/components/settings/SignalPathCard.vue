<template>
  <SettingCard
    id="setting-signal-path"
    :title="t('settings.audio.signalPath.title')"
    :description="t('settings.audio.signalPath.description')"
  >
    <template #icon><Waypoints :size="22" /></template>

    <ol v-if="stages.length" class="path">
      <li v-for="s in stages" :key="s.id" class="stage">
        <span class="stage-label">{{ t(s.labelKey) }}</span>
        <span class="stage-value">
          {{ s.value }}
          <small v-if="s.note" class="stage-note">{{ s.note }}</small>
        </span>
      </li>
    </ol>
    <p v-else class="idle">{{ t("settings.audio.signalPath.idle") }}</p>

    <ul class="integrity" :aria-label="t('settings.audio.signalPath.integrity')">
      <li v-for="line in integrity" :key="line.id" :class="line.tone">
        <component :is="line.tone === 'ok' ? Check : TriangleAlert" :size="16" aria-hidden="true" />
        <span>{{ line.text }}</span>
      </li>
    </ul>
  </SettingCard>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Waypoints, Check, TriangleAlert } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import { buildSignalPath } from "../../utils/signalPath.js"
import SettingCard from "../ui/SettingCard.vue"

const { t } = useI18n()
const player = usePlayerStore()

const volumePct = computed(() => Math.round((player.volume ?? 1) * 100))
const eqActive = computed(() => player.eqEnabled && player.eqBands.some((b) => b !== 0))

const outputName = computed(() => {
  const device = player.outputDevices?.find((d) => d.deviceId === player.outputDeviceId)
  return player.outputDeviceId && device?.label ? device.label : t("signal.defaultDevice")
})

const isAppleTrack = computed(
  () =>
    player.currentTrack?.source === "apple" ||
    (typeof player.currentTrack?.file_path === "string" &&
      player.currentTrack.file_path.startsWith("apple://"))
)

const stages = computed(() =>
  buildSignalPath(player.currentTrack, {
    eqEnabled: player.eqEnabled,
    eqPreset: player.eqPreset === "Custom" ? t("signal.customEq") : player.eqPreset,
    outputName: outputName.value,
    outputRate: player.outputSampleRate,
    engine: isAppleTrack.value ? "apple-web" : player.playbackEngine,
    engineVersion: player.engineInfo?.version,
    gain: { volumePct: volumePct.value, normalized: player.normalizationEnabled },
  }),
)

// What changes the signal before the device. The web engine is also never
// bit-perfect: the browser mixer owns the sample rate.
const alterations = computed(() => {
  const out = []
  if (eqActive.value) out.push(t("settings.audio.signalPath.reasons.eq"))
  if (player.normalizationEnabled) out.push(t("settings.audio.signalPath.reasons.normalization"))
  if (volumePct.value < 100) out.push(t("settings.audio.signalPath.reasons.volume", { pct: volumePct.value }))
  return out
})

const integrity = computed(() => {
  const lines = []
  const base = "settings.audio.signalPath"
  const effectiveWeb = isAppleTrack.value || player.playbackEngine === "web"
  if (effectiveWeb) {
    const rate = player.outputSampleRate > 0 ? +(player.outputSampleRate / 1000).toFixed(1) : 0
    lines.push({
      id: "mixer",
      tone: "warn",
      text: rate ? t(`${base}.mixer`, { rate }) : t(`${base}.mixerUnknown`),
    })
  }
  if (alterations.value.length) {
    const joined = alterations.value.join(t(`${base}.join`))
    lines.push({ id: "altered", tone: "warn", text: t(`${base}.altered`, { reasons: joined }) })
  } else if (!effectiveWeb && player.playbackEngine === "native") {
    lines.push({ id: "unaltered", tone: "ok", text: t(`${base}.unaltered`) })
  }
  return lines
})
</script>

<style scoped>
.path {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
  padding: 0;
  list-style: none;
}

.stage {
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr);
  gap: var(--space-3);
  align-items: baseline;
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
}

.stage:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.stage-label {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.stage-value {
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.stage-note {
  margin-left: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--font-size-xs);
}

.idle {
  margin: 0 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.integrity {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.integrity li {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.integrity svg {
  flex: none;
  margin-top: 2px;
}

.integrity .ok svg {
  color: var(--success);
}

.integrity .warn svg {
  color: var(--text-tertiary);
}
</style>
