<template>
  <div class="spectrum">
    <button type="button" class="toggle" data-action="spectrum" :aria-expanded="open ? 'true' : 'false'" @click="toggle">
      {{ open ? t("enhanceStudio.spectrumHide") : t("enhanceStudio.spectrumShow") }}
    </button>
    <div v-if="open" class="panel">
      <p v-if="status === 'loading'" class="note">{{ t("enhanceStudio.spectrumLoading") }}</p>
      <p v-else-if="status === 'error'" class="note">{{ t("enhanceStudio.spectrumFailed") }}</p>
      <template v-else-if="result">
        <canvas ref="canvas" class="plot" width="480" height="96" role="img" :aria-label="t('enhanceStudio.spectrumLabel')"></canvas>
        <p class="note mono">
          {{ t("enhanceStudio.spectrumTop", { original: result.original, enhanced: result.enhanced }) }}
        </p>
      </template>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref } from "vue"
import { useI18n } from "vue-i18n"
import { analyseFile, rolloffHz } from "../../utils/spectrum.js"

const props = defineProps({
  originalPath: { type: String, required: true },
  outputPath: { type: String, required: true },
})
const { t } = useI18n()
const open = ref(false)
const status = ref("idle")
const result = ref(null)
const canvas = ref(null)
let specs = null

const khz = (hz) => (hz / 1000).toFixed(1)

function draw() {
  const el = canvas.value
  if (!el || !specs) return
  const ctx = el.getContext("2d")
  if (!ctx) return
  const css = getComputedStyle(el)
  const grid = css.getPropertyValue("--border-subtle").trim() || "#444"
  const dim = css.getPropertyValue("--text-tertiary").trim() || "#888"
  const hot = css.getPropertyValue("--accent").trim() || "#fff"
  const { width: w, height: h } = el
  ctx.clearRect(0, 0, w, h)
  ctx.strokeStyle = grid
  ctx.lineWidth = 1
  for (let i = 1; i < 4; i++) {
    ctx.beginPath()
    ctx.moveTo(0, (h * i) / 4)
    ctx.lineTo(w, (h * i) / 4)
    ctx.stroke()
  }
  const line = (spec, color) => {
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    spec.db.forEach((v, i) => {
      const x = (i / (spec.db.length - 1)) * w
      const y = h - Math.min(1, Math.max(0, (v + 110) / 110)) * h
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  line(specs.original, dim)
  line(specs.enhanced, hot)
}

async function toggle() {
  open.value = !open.value
  if (!open.value || specs) {
    if (open.value) await nextTick(draw)
    return
  }
  status.value = "loading"
  try {
    const [a, b] = await Promise.all([window.api.playTrack(props.originalPath), window.api.playTrack(props.outputPath)])
    const [original, enhanced] = await Promise.all([analyseFile(a), analyseFile(b)])
    specs = { original, enhanced }
    result.value = { original: khz(rolloffHz(original)), enhanced: khz(rolloffHz(enhanced)) }
    status.value = "ready"
    await nextTick(draw)
  } catch (err) {
    window.api.error?.(`EnhanceSpectrum :: analyse failed: ${err?.message ?? err}`)
    status.value = "error"
  }
}
</script>

<style scoped>
.spectrum {
  flex-basis: 100%;
}
.toggle {
  padding: 0;
  background: none;
  border: none;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  text-decoration: underline;
  cursor: pointer;
}
.toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin-top: var(--space-2);
}
.plot {
  width: 100%;
  max-width: 480px;
  height: 96px;
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
}
.note {
  margin: 0;
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.mono {
  font-family: var(--font-mono);
}
</style>
