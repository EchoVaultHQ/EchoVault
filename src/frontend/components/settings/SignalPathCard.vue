<template>
  <SettingCard
    id="setting-signal-path"
    :title="t('settings.audio.signalPath.title')"
    :description="nowLine || t('settings.audio.signalPath.description')"
  >
    <dl v-if="stages.length" class="stages">
      <div v-for="s in stages" :key="s.id" class="stage">
        <dt>{{ t(s.labelKey) }}</dt>
        <dd>
          {{ s.value }}
          <span v-if="s.note" class="stage-note">{{ s.note }}</span>
        </dd>
      </div>
    </dl>
    <p v-else class="idle">{{ t("settings.audio.signalPath.idle") }}</p>

    <ul class="integrity" :aria-label="t('settings.audio.signalPath.integrity')">
      <li v-for="line in integrity" :key="line.id" :class="line.tone">
        <component :is="line.tone === 'ok' ? Check : TriangleAlert" :size="14" aria-hidden="true" />
        <span>{{ line.text }}</span>
      </li>
    </ul>
  </SettingCard>
</template>

<script setup>
import { isServerPath, isYouTubePath } from "../../utils/sourcePath.js"
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Check, TriangleAlert } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import SettingCard from "../ui/SettingCard.vue"
import { buildSignalPath } from "../../utils/signalPath.js"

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

// "96 kHz · 24-bit · Exclusive" for what the native engine opened, else "".
const isServerTrack = computed(
  () => isServerPath(player.currentTrack?.file_path) || isYouTubePath(player.currentTrack?.file_path)
)
// The engine actually making the sound: server songs always use the web player.
const engine = computed(() => (isServerTrack.value ? "web" : player.playbackEngine))

const outputNote = computed(() => {
  const info = engine.value === "native" ? player.outputInfo : null
  if (!info || !info.sampleRate) return ""
  const rate = `${+(info.sampleRate / 1000).toFixed(1)} kHz`
  const depth = info.float ? "32-bit float" : `${info.bitDepth}-bit`
  const mode = t(info.mode === "exclusive" ? "signal.exclusive" : "signal.shared")
  return [rate, depth, mode].join(" · ")
})

const stages = computed(() =>
  buildSignalPath(player.currentTrack, {
    eqEnabled: player.eqEnabled,
    eqPreset: player.eqPreset === "Custom" ? t("signal.customEq") : player.eqPreset,
    outputName: outputName.value,
    outputRate: player.outputSampleRate,
    outputNote: outputNote.value,
    engine: isAppleTrack.value ? "apple-web" : engine.value,
    engineVersion: player.engineInfo?.version,
    gain: { volumePct: volumePct.value, normalized: player.normalizationEnabled },
  }),
)

// What changes the signal before the device. The web engine is also never
// bit-perfect: the browser mixer owns the sample rate.
const alterations = computed(() => {
  const out = []
  // Bit-perfect skips all three, so nothing here is applied while it holds.
  if (nativeInfo.value?.bitPerfect) return out
  if (eqActive.value && !player.appleEncrypted) out.push(t("settings.audio.signalPath.reasons.eq"))
  if (player.normalizationEnabled && !player.appleEncrypted) out.push(t("settings.audio.signalPath.reasons.normalization"))
  if (volumePct.value < 100) out.push(t("settings.audio.signalPath.reasons.volume", { pct: volumePct.value }))
  return out
})

const nativeInfo = computed(() => (engine.value === "native" ? player.outputInfo : null))

const integrity = computed(() => {
  const lines = []
  const base = "settings.audio.signalPath"
  const effectiveWeb = isAppleTrack.value || engine.value === "web"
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
  } else if (!effectiveWeb && engine.value === "native") {
    lines.push({ id: "unaltered", tone: "ok", text: t(`${base}.unaltered`) })
  }
  const info = effectiveWeb ? null : nativeInfo.value
  if (info?.bitPerfect) {
    lines.push({ id: "bitPerfect", tone: "ok", text: t(`${base}.bitPerfect`) })
  } else if (info && player.bitPerfect) {
    // Asked for bit-perfect, but the stream cannot be: say why.
    const why = info.fallbackReason
      ? t(`${base}.fallback`, { reason: info.fallbackReason })
      : info.converting
        ? t(`${base}.converting`)
        : t(`${base}.notBitPerfect`)
    lines.push({ id: "notBitPerfect", tone: "warn", text: why })
  } else if (info?.fallbackReason) {
    lines.push({ id: "fallback", tone: "warn", text: t(`${base}.fallback`, { reason: info.fallbackReason }) })
  }
  return lines
})

const nowLine = computed(() => {
  const trk = player.currentTrack
  if (!trk?.title) return ""
  return [trk.title, trk.artist].filter(Boolean).join(" — ")
})
</script>

<style scoped>
.stages {
  margin: 0;
}

.stage {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-2) 0;
  font-size: var(--font-size-sm);
}

.stage dt {
  color: var(--text-secondary);
}

.stage dd {
  margin: 0;
  min-width: 0;
  text-align: right;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.stage-note {
  display: block;
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.idle {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.integrity {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: var(--space-3) 0 0;
  padding: 0;
  list-style: none;
}
.integrity:empty { display: none; }

.integrity li {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--text-secondary);
}
.integrity svg { flex: none; margin-top: 2px; }
.integrity .ok svg { color: var(--meter-low); }
.integrity .warn svg { color: var(--meter-mid); }
</style>
