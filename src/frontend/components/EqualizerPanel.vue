<template>
  <div class="eq-panel" :class="{ disabled: !enabled }">
    <div class="eq-toolbar">
      <span class="label-mono">eq <span class="sep">/</span> <span class="count">{{ EQ_BANDS.length }} bands</span></span>
      <select
        class="eq-preset-select"
        :value="preset"
        :disabled="!enabled"
        @change="$emit('update-preset', $event.target.value)"
      >
        <option v-if="preset === 'Custom'" value="Custom" disabled>
          {{ t("settings.audio.equalizer.presets.Custom") }}
        </option>
        <option v-for="name in PRESET_NAMES" :key="name" :value="name">
          {{ t(`settings.audio.equalizer.presets.${name}`) }}
        </option>
      </select>
    </div>

    <div class="eq-chart">
      <!-- dB axis -->
      <div class="eq-axis" aria-hidden="true">
        <span v-for="tick in TICKS" :key="tick" :style="{ top: tickTop(tick) }">
          {{ tick > 0 ? `+${tick}` : tick }}
        </span>
      </div>

      <div class="eq-plot">
        <!-- gridlines + response curve share the sliders' coordinate space -->
        <div class="eq-grid" aria-hidden="true">
          <i v-for="tick in TICKS" :key="tick" :class="{ zero: tick === 0 }" :style="{ top: tickTop(tick) }"></i>
        </div>

        <svg class="eq-curve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="eq-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
              <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path class="curve-area" :d="areaPath" fill="url(#eq-fill)" />
          <path class="curve-line" :d="linePath" />
        </svg>

        <div class="eq-bands">
          <div v-for="(freq, i) in EQ_BANDS" :key="freq" class="eq-band">
            <span class="eq-db-label" :class="{ active: bands[i] !== 0 }">{{ formatDb(bands[i]) }}</span>
            <input
              type="range"
              class="eq-slider"
              min="-12"
              max="12"
              step="1"
              :value="bands[i]"
              :disabled="!enabled"
              :aria-label="`${formatFreq(freq)} Hz`"
              @input="$emit('update-band', i, Number($event.target.value))"
            />
            <span class="eq-freq-label">{{ formatFreq(freq) }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { EQ_BANDS, PRESET_NAMES } from "../utils/eqPresets.js"

const props = defineProps({
  bands: { type: Array, required: true },
  preset: { type: String, required: true },
  enabled: { type: Boolean, required: true },
})

defineEmits(["update-band", "update-preset"])

const { t } = useI18n()

const TICKS = [12, 6, 0, -6, -12]
const formatDb = (db) => (db > 0 ? `+${db}` : `${db}`)
const formatFreq = (freq) => (freq >= 1000 ? `${freq / 1000}k` : `${freq}`)

// dB -> % of plot height. The slider thumb is ~14px inside a 160px track, so
// the curve and gridlines inset by the same amount to line up with the thumbs.
const PLOT_H = 160
const THUMB = 14
const yPct = (db) => ((THUMB / 2 + ((12 - db) / 24) * (PLOT_H - THUMB)) / PLOT_H) * 100
const tickTop = (db) => `${yPct(db)}%`

// Smooth Catmull-Rom -> cubic Bezier through the band points.
const points = computed(() => {
  const n = props.bands.length
  return props.bands.map((db, i) => [((i + 0.5) / n) * 100, yPct(db)])
})
const linePath = computed(() => {
  const p = points.value
  if (!p.length) return ""
  let d = `M ${p[0][0]} ${p[0][1]}`
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] || p[i]
    const p1 = p[i]
    const p2 = p[i + 1]
    const p3 = p[i + 2] || p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${p2[0]} ${p2[1]}`
  }
  return d
})
const areaPath = computed(() => {
  const p = points.value
  if (!p.length) return ""
  return `${linePath.value} L ${p[p.length - 1][0]} 100 L ${p[0][0]} 100 Z`
})
</script>

<style scoped>
.eq-panel {
  margin-top: var(--space-5);
  transition: opacity var(--dur-base) var(--ease-out);
}

.eq-panel.disabled {
  opacity: 0.45;
}

.eq-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.eq-preset-select {
  appearance: none;
  -webkit-appearance: none;
  min-width: 160px;
  padding: 7px 34px 7px 14px;
  border: none;
  border-radius: var(--radius-full);
  background-color: var(--surface-0);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23828282' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 12px center;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  cursor: pointer;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}

.eq-preset-select:hover:not(:disabled) {
  box-shadow: inset 0 0 0 1px var(--text-tertiary);
}

.eq-preset-select:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--accent);
}

.eq-preset-select:disabled {
  cursor: not-allowed;
}

.eq-chart {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr);
  gap: var(--space-2);
  padding: var(--space-4) var(--space-4) var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

/* The axis and plot share a 160px band area so ticks line up with thumbs.
   Offset by the dB-label row above (24px) */
.eq-axis,
.eq-plot {
  position: relative;
}

.eq-axis {
  margin-top: 24px;
  height: 160px;
}

.eq-axis span {
  position: absolute;
  right: 0;
  transform: translateY(-50%);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.eq-grid,
.eq-curve {
  position: absolute;
  left: 0;
  right: 0;
  top: 24px;
  height: 160px;
  pointer-events: none;
}

/* An <svg> is a replaced element: left/right: 0 does not stretch it, so without
   an explicit width it takes its viewBox's 1:1 shape (160px wide) and the curve
   covers only the first two bands. */
.eq-curve {
  width: 100%;
}

.eq-grid i {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed var(--border-subtle);
}

.eq-grid i.zero {
  border-top: 1px solid var(--border-strong);
}

.curve-line {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
  transition: d var(--dur-base) var(--ease-out);
}

.curve-area {
  transition: d var(--dur-base) var(--ease-out);
}

.eq-bands {
  position: relative;
  display: flex;
  justify-content: space-between;
}

.eq-band {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.eq-db-label {
  height: 24px;
  line-height: 24px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  transition: color var(--dur-fast) var(--ease-out);
}

.eq-db-label.active {
  color: var(--text-primary);
}

.eq-freq-label {
  margin-top: var(--space-2);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
}

/* Native range, rotated with writing-mode (keeps keyboard + a11y). Only the
   thumb is drawn; the curve and gridlines supply the visual track. */
.eq-slider {
  -webkit-appearance: none;
  appearance: none;
  writing-mode: vertical-lr;
  direction: rtl;
  width: 24px;
  height: 160px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}

.eq-slider::-webkit-slider-runnable-track {
  width: 2px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--border-strong) 70%, transparent);
}

.eq-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 14px;
  height: 14px;
  margin-left: -6px;
  border-radius: 50%;
  background: var(--text-primary);
  box-shadow: 0 0 0 3px var(--surface-0), 0 0 0 4px var(--border-strong), 0 2px 6px rgba(0, 0, 0, 0.6);
  transition: transform var(--dur-fast) var(--ease-spring), box-shadow var(--dur-fast) var(--ease-out);
}

.eq-slider:hover:not(:disabled)::-webkit-slider-thumb {
  transform: scale(1.2);
}

.eq-slider:active:not(:disabled)::-webkit-slider-thumb {
  transform: scale(1.35);
  box-shadow: 0 0 0 3px var(--surface-0), 0 0 0 4px var(--accent);
}

.eq-slider:focus-visible {
  outline: none;
}

.eq-slider:focus-visible::-webkit-slider-thumb {
  box-shadow: 0 0 0 3px var(--surface-0), 0 0 0 5px var(--accent);
}

.eq-slider:disabled {
  cursor: not-allowed;
}
</style>
