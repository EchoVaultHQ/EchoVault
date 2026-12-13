<template>
  <li class="queue-row" :class="`state-${job.state}`" :style="{ '--row-i': Math.min(index, 12) }">
    <div class="main">
      <div class="text">
        <span class="title" :title="job.title">{{ job.title }}</span>
        <span class="artist">{{ job.artist }}</span>
      </div>
      <span v-if="size" class="size">{{ size }}</span>
      <span class="state-chip" :class="`chip-${job.state}`">
        <Check v-if="job.state === 'done'" :size="12" aria-hidden="true" />
        <TriangleAlert v-else-if="job.state === 'error'" :size="12" aria-hidden="true" />
        {{ t(`enhanceStudio.states.${job.state}`) }}
      </span>
      <div class="actions">
        <IconButton v-if="job.state === 'running'" data-action="cancel" :label="t('common.cancel')" @click="$emit('cancel', job.id)">
          <X :size="16" aria-hidden="true" />
        </IconButton>
        <IconButton v-if="canRetry" data-action="retry" :label="t('enhanceStudio.retry')" @click="$emit('retry', job.id)">
          <RotateCcw :size="16" aria-hidden="true" />
        </IconButton>
        <IconButton v-if="canRemove" data-action="remove" :label="t('enhanceStudio.remove')" @click="$emit('remove', job.id)">
          <Trash2 :size="16" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
    <div v-if="job.state === 'running'" class="progress-line">
      <div
        class="bar"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="job.pct == null ? undefined : pct"
        :aria-valuetext="valueText"
        :aria-label="`${t('enhanceStudio.states.running')}: ${job.title}`"
      >
        <div v-if="job.pct == null" class="fill indeterminate"></div>
        <div v-else class="fill" :style="{ transform: `scaleX(${pct / 100})` }"></div>
      </div>
      <span class="eta">{{ eta || "—" }}</span>
    </div>
    <div v-if="job.state === 'error'" class="failure">
      <p class="error">{{ friendly }}</p>
      <button v-if="job.error" type="button" class="details-toggle" :aria-expanded="showDetails ? 'true' : 'false'" @click="showDetails = !showDetails">
        {{ showDetails ? t("enhanceStudio.hideDetails") : t("enhanceStudio.details") }}
      </button>
      <pre v-if="showDetails && job.error" class="raw">{{ job.error }}</pre>
    </div>
  </li>
</template>

<script setup>
import { computed, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Check, RotateCcw, Trash2, TriangleAlert, X } from "@lucide/vue"
import IconButton from "../ui/IconButton.vue"
import { classifyEnhanceError } from "../../../shared/enhanceErrors.js"
import { formatEta } from "../../utils/etaFormat.js"

const props = defineProps({
  job: { type: Object, required: true },
  index: { type: Number, default: 0 },
})
defineEmits(["cancel", "retry", "remove"])
const { t } = useI18n()
const showDetails = ref(false)

const canRetry = computed(() => props.job.state === "error" || props.job.state === "canceled")
const canRemove = computed(() => ["queued", "error", "canceled"].includes(props.job.state))
const pct = computed(() => Math.min(100, Math.max(0, Math.round(props.job.pct ?? 0))))
const eta = computed(() => formatEta(props.job.etaSec))
const friendly = computed(() => t(`enhanceStudio.errors.${classifyEnhanceError(props.job.error)}`))
const valueText = computed(() =>
  props.job.pct == null ? t("enhanceStudio.states.running") : `${pct.value}%${eta.value ? ", " + t("enhanceStudio.eta", { time: eta.value }) : ""}`,
)

const size = computed(() => {
  const b = props.job.sizeBytes
  if (!b && b !== 0) return ""
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`
  return `${(b / (1024 * 1024)).toFixed(1)} MB`
})
</script>

<style scoped>
.queue-row {
  list-style: none;
  padding: var(--space-3) var(--space-4);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  animation: rowIn var(--dur-base, 240ms) var(--ease-out) both;
  animation-delay: calc(var(--row-i, 0) * 30ms);
}
.queue-row.state-running {
  border-color: var(--accent);
}
.main {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 200px;
}
.title,
.artist {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.title {
  color: var(--text-primary);
  font-weight: 600;
}
.artist {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
.size,
.eta {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.chip-running {
  color: var(--accent);
  border-color: var(--accent);
}
.chip-done {
  color: var(--success, var(--accent));
  border-color: currentColor;
}
.chip-error {
  color: var(--danger);
  border-color: currentColor;
}
.actions {
  display: flex;
  gap: var(--space-1, 4px);
}
.progress-line {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-2);
}
.bar {
  flex: 1;
  height: 3px;
  position: relative;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  overflow: hidden;
}
.fill {
  height: 100%;
  background: var(--accent);
  transform-origin: left;
  transition: transform var(--dur-base, 240ms) var(--ease-out);
}
.fill.indeterminate {
  width: 40%;
  animation: indeterminate 1.4s var(--ease-in-out) infinite;
}
.failure {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2) var(--space-3);
  margin-top: var(--space-2);
}
.error {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--danger);
}
.details-toggle {
  padding: 0;
  background: none;
  border: none;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  text-decoration: underline;
  cursor: pointer;
}
.details-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}
.raw {
  flex-basis: 100%;
  margin: 0;
  padding: var(--space-2);
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
}
@keyframes rowIn {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .queue-row { animation: none; }
  .fill { transition: none; }
  .fill.indeterminate { animation: none; width: 100%; opacity: 0.5; }
}
:root[data-motion="reduced"] .queue-row { animation: none; }
:root[data-motion="reduced"] .fill { transition: none; }
:root[data-motion="reduced"] .fill.indeterminate { animation: none; width: 100%; opacity: 0.5; }
</style>
