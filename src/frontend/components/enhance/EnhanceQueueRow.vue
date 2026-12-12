<template>
  <li class="queue-row" :class="`state-${job.state}`" :style="{ '--row-i': index }">
    <div class="main">
      <div class="text">
        <span class="title">{{ job.title }}</span>
        <span class="artist">{{ job.artist }}</span>
      </div>
      <span v-if="size" class="size">{{ size }}</span>
      <Chip class="state">{{ t(`enhanceStudio.states.${job.state}`) }}</Chip>
      <div class="actions">
        <IconButton v-if="canCancel" data-action="cancel" :label="t('common.cancel')" @click="$emit('cancel', job.id)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </IconButton>
        <IconButton v-if="canRetry" data-action="retry" :label="t('enhanceStudio.retry')" @click="$emit('retry', job.id)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" /></svg>
        </IconButton>
        <IconButton v-if="job.state === 'queued'" data-action="remove" :label="t('buttons.remove')" @click="$emit('remove', job.id)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" /></svg>
        </IconButton>
      </div>
    </div>
    <div v-if="job.state === 'running'" class="progress-line">
      <div
        class="bar"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="pct"
        :aria-label="job.title"
      >
        <div v-if="job.pct == null" class="fill indeterminate"></div>
        <div v-else class="fill" :style="{ transform: `scaleX(${pct / 100})` }"></div>
      </div>
      <span class="eta">{{ eta }}</span>
    </div>
    <p v-if="job.state === 'error' && job.error" class="error">{{ job.error }}</p>
  </li>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import Chip from "../ui/Chip.vue"
import IconButton from "../ui/IconButton.vue"

const props = defineProps({
  job: { type: Object, required: true },
  index: { type: Number, default: 0 },
})
defineEmits(["cancel", "retry", "remove"])
const { t } = useI18n()

const canCancel = computed(() => props.job.state === "queued" || props.job.state === "running")
const canRetry = computed(() => props.job.state === "error" || props.job.state === "canceled")
const pct = computed(() => Math.min(100, Math.max(0, Math.round(props.job.pct ?? 0))))

const size = computed(() => {
  const b = props.job.sizeBytes
  if (!b && b !== 0) return ""
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`
  return `${(b / (1024 * 1024)).toFixed(1)} MB`
})

const eta = computed(() => {
  const s = props.job.etaSec
  if (s == null) return "—"
  const total = Math.max(0, Math.round(s))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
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
}
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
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
.state {
  cursor: default;
  pointer-events: none;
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
.error {
  margin: var(--space-2) 0 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--danger);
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
</style>
