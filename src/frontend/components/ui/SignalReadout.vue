<template>
  <ol class="signal-readout" :aria-label="t('signal.title')">
    <li v-for="s in stages" :key="s.id" class="stage" :data-stage="s.id">
      <span class="stage-label t-caption">
        <span class="stage-node" aria-hidden="true"></span>
        {{ t(s.labelKey) }}
      </span>
      <span class="stage-value t-mono" :title="s.value">{{ s.value }}</span>
      <span v-if="s.note || s.noteKey" class="stage-note">
        {{ s.note || t(s.noteKey, { pct: s.notePct }) }}
      </span>
    </li>
  </ol>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { useSignalStages } from "../../utils/useSignalStages.js"

const { t } = useI18n()
const { stages } = useSignalStages()
</script>

<style scoped>
/* The path reads left to right like the signal does; a hairline runs through
   the nodes so the stages read as one chain, not a row of cards. */
.signal-readout {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  align-items: stretch;
  gap: var(--space-5);
  min-width: 0;
}

.stage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 0 1 auto;
}

.stage + .stage {
  padding-left: var(--space-5);
  border-left: 1px solid var(--border-subtle);
}

.stage-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.stage-node {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
}

.stage-value {
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stage-note {
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  white-space: nowrap;
}

/* narrow bars: wrap into two columns instead of clipping values */
@container (max-width: 900px) {
  .signal-readout {
    flex-wrap: wrap;
    row-gap: var(--space-3);
  }
}
</style>
