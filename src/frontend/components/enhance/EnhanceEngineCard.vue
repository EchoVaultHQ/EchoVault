<template>
  <section
    class="engine glass-card"
    :class="`is-${state}`"
    style="--card-i: 0"
    data-testid="engine"
    :data-state="state"
    :aria-label="t('enhanceStudio.engine.label')"
  >
    <span class="badge" aria-hidden="true">
      <Check v-if="state === 'ready'" :size="18" />
      <Download v-else-if="state === 'missing' || state === 'downloading'" :size="18" />
      <TriangleAlert v-else-if="state === 'unsupported' || state === 'error'" :size="18" />
      <Cpu v-else :size="18" />
    </span>

    <div class="body">
      <div class="top">
        <h2 class="title">{{ t(`enhanceStudio.engine.${state}.title`) }}</h2>
        <span class="chip mono">{{ t(`enhanceStudio.engine.${state}.chip`) }}</span>
      </div>
      <p class="desc">{{ description }}</p>

      <div v-if="state === 'downloading'" class="progress" aria-live="polite">
        <div
          v-if="pct != null"
          class="track"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(pct)"
          :aria-valuetext="`${Math.round(pct)}%`"
          :aria-label="t('enhanceStudio.engine.downloading.title')"
        >
          <div class="fill" :style="{ transform: `scaleX(${Math.min(1, Math.max(0, pct / 100))})` }"></div>
        </div>
        <div v-else class="track" role="progressbar" aria-busy="true" :aria-label="t('enhanceStudio.engine.downloading.title')">
          <div class="fill indeterminate"></div>
        </div>
        <span class="progress-meta mono">
          <template v-if="pct != null">{{ Math.round(pct) }}%</template>
          <template v-if="message"> · {{ message }}</template>
        </span>
      </div>
    </div>

    <BaseButton v-if="state === 'missing'" variant="primary" data-action="download" @click="$emit('download')">
      {{ t("enhanceStudio.download") }} · {{ sizeText }}
    </BaseButton>
    <BaseButton v-else-if="state === 'error'" variant="primary" data-action="download" @click="$emit('download')">
      {{ t("enhanceStudio.engine.retry") }}
    </BaseButton>
  </section>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Check, Cpu, Download, TriangleAlert } from "@lucide/vue"
import BaseButton from "../ui/BaseButton.vue"

const props = defineProps({
  // checking | missing | downloading | error | ready | unsupported
  state: { type: String, default: "checking" },
  totalBytes: { type: Number, default: 0 },
  pct: { type: Number, default: null },
  message: { type: String, default: "" },
})
defineEmits(["download"])
const { t } = useI18n()

const sizeText = computed(() => `${(props.totalBytes / (1024 * 1024)).toFixed(0)} MB`)
const description = computed(() => t(`enhanceStudio.engine.${props.state}.desc`, { size: sizeText.value }))
</script>

<style scoped>
.engine {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4);
}
.badge {
  flex: none;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}
.is-ready .badge {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast);
}
.is-missing .badge,
.is-downloading .badge {
  color: var(--accent);
  border-color: var(--accent);
}
.is-error .badge {
  color: var(--danger);
  border-color: var(--danger);
}
.is-error .chip {
  color: var(--danger);
  border-color: var(--danger);
}
.is-unsupported .badge {
  color: var(--text-primary);
  border-color: var(--border-strong);
}
.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1, 4px);
}
.top {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-lg);
  line-height: 1.2;
  color: var(--text-primary);
}
.chip {
  padding: 2px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
}
.is-ready .chip {
  color: var(--accent);
  border-color: var(--accent);
}
.mono {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.desc {
  margin: 0;
  max-width: 62ch;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}
.progress {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
.track {
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  overflow: hidden;
}
.fill {
  height: 100%;
  width: 100%;
  background: var(--accent);
  transform-origin: left center;
  transition: transform var(--dur-base) var(--ease-out);
}
.fill.indeterminate {
  width: 40%;
  animation: indeterminate 1.4s var(--ease-in-out) infinite;
}
.progress-meta {
  color: var(--text-tertiary);
}
@media (max-width: 640px) {
  .engine {
    flex-wrap: wrap;
  }
}
@media (prefers-reduced-motion: reduce) {
  .fill.indeterminate { animation: none; width: 100%; opacity: 0.5; }
}
:root[data-motion="reduced"] .fill.indeterminate { animation: none; width: 100%; opacity: 0.5; }
</style>
