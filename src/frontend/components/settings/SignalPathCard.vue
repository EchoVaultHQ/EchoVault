<template>
  <section
    id="setting-signal-path"
    class="hero card"
    :class="verdict.tone"
    :aria-label="t('settings.audio.signalPath.title')"
  >
    <header class="hero-head">
      <div class="hero-titles">
        <h3 class="verdict">{{ t("settings.audio.signalPath.title") }}</h3>
        <p class="hero-sub">{{ nowLine || t("settings.audio.signalPath.description") }}</p>
      </div>
      <FormatBadge v-if="stages.length" :track="player.currentTrack" codec />
    </header>

    <ol v-if="stages.length" class="chain" :class="{ live: player.isPlaying }" :style="{ '--n': stages.length }">
      <li class="trace" aria-hidden="true"></li>
      <li v-for="s in stages" :key="s.id" class="stage">
        <span class="node" aria-hidden="true"></span>
        <span class="stage-label">{{ t(s.labelKey) }}</span>
        <span class="stage-value" :title="s.value">{{ s.value }}</span>
        <span v-if="s.note" class="stage-note">{{ s.note }}</span>
      </li>
    </ol>
    <p v-else class="idle">{{ t("settings.audio.signalPath.idle") }}</p>

    <ul class="integrity" :aria-label="t('settings.audio.signalPath.integrity')">
      <li v-for="line in integrity" :key="line.id" :class="line.tone">
        <component :is="line.tone === 'ok' ? Check : TriangleAlert" :size="14" aria-hidden="true" />
        <span>{{ line.text }}</span>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Check, TriangleAlert } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import FormatBadge from "../ui/FormatBadge.vue"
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
const outputNote = computed(() => {
  const info = player.playbackEngine === "native" ? player.outputInfo : null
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
    engine: isAppleTrack.value ? "apple-web" : player.playbackEngine,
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

const nativeInfo = computed(() => (player.playbackEngine === "native" ? player.outputInfo : null))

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

// Only the trace colour comes from this: green when nothing touches the signal,
// amber when EQ / gain / volume do, grey otherwise.
const verdict = computed(() => {
  const ids = integrity.value.map((l) => l.id)
  if (!stages.value.length) return { tone: "idle" }
  if (ids.includes("mixer")) return { tone: "mixed" }
  if (ids.includes("altered")) return { tone: "processed" }
  if (ids.includes("bitPerfect") || ids.includes("unaltered")) return { tone: "ok" }
  return { tone: "mixed" }
})
</script>

<style scoped>
.hero {
  position: relative;
  padding: var(--space-6) var(--space-6) var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  scroll-margin-top: var(--space-4);
  overflow: hidden;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  --signal: var(--text-tertiary);
}
.hero.ok { --signal: var(--meter-low); }
.hero.processed { --signal: var(--meter-mid); }
.hero:focus { outline: none; }

/* a quiet wash of the signal colour */
.hero::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(45% 70% at 12% 0%, color-mix(in srgb, var(--signal) 14%, transparent), transparent 70%);
}
.hero > * { position: relative; z-index: 1; }

.hero.flash { animation: hero-flash 1.2s var(--ease-out); }
@keyframes hero-flash { 0% { box-shadow: var(--shadow-raised), 0 0 0 2px var(--accent); } 100% { box-shadow: var(--shadow-raised), 0 0 0 2px transparent; } }

.hero-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}
.hero-titles { min-width: 0; }

/* the card's one editorial moment: the serif title */
.verdict {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 3.4vw, 3rem);
  line-height: 1.05;
  letter-spacing: -0.015em;
  color: var(--text-primary);
  text-wrap: balance;
}
.hero.idle .verdict { color: var(--text-secondary); }

.hero-sub {
  margin: var(--space-2) 0 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.02em;
  color: var(--text-tertiary);
}

/* source -> engine -> processing -> output: one continuous trace that
   gathers colour as the signal arrives at the output */
.chain {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  row-gap: var(--space-5);
  margin: var(--space-6) 0 0;
  padding: 0;
  list-style: none;
}

.trace {
  position: absolute;
  top: 6px;
  left: 6px;
  right: calc(100% / var(--n) - 6px);
  height: 2px;
  border-radius: var(--radius-full);
  background: linear-gradient(90deg, var(--border-strong), var(--signal));
  overflow: hidden;
}

/* while audio plays, a bright band runs the length of the trace: transform only */
.chain.live .trace::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    transparent 38%,
    color-mix(in srgb, var(--signal) 40%, var(--text-primary)) 50%,
    transparent 62%
  );
  animation: flow 3.4s var(--ease-in-out) infinite;
}
@keyframes flow {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}

.stage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding-right: var(--space-4);
}

.node {
  position: relative;
  z-index: 1;
  width: 12px;
  height: 12px;
  margin-bottom: var(--space-3);
  border-radius: 50%;
  background: var(--surface-1);
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--signal) 55%, var(--border-strong));
}
.stage:last-child .node {
  background: var(--signal);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--signal) 22%, transparent);
}

.stage-label {
  font-size: var(--font-size-xs);
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-tertiary);
}

.stage-value {
  font-family: var(--font-mono);
  font-size: var(--font-size-base);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.stage-note {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--text-tertiary);
}

.idle {
  margin: var(--space-5) 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.integrity {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: var(--space-5) 0 0;
  padding: var(--space-4) 0 0;
  border-top: 1px solid var(--border-subtle);
  list-style: none;
}
.integrity:empty { display: none; }

.integrity li {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  max-width: 78ch;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}
.integrity svg { flex: none; margin-top: 3px; }
.integrity .ok svg { color: var(--meter-low); }
.integrity .warn svg { color: var(--meter-mid); }

@media (prefers-reduced-motion: reduce) {
  .hero, .hero.flash { animation: none; }
  .chain.live .trace::after { animation: none; display: none; }
}
:root[data-motion="reduced"] .hero,
:root[data-motion="reduced"] .hero.flash { animation: none; }
:root[data-motion="reduced"] .chain.live .trace::after { animation: none; display: none; }

/* too narrow for one row: two columns, no trace */
@container (max-width: 760px) {
  .chain { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .trace { display: none; }
}
</style>
