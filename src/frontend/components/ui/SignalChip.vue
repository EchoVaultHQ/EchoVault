<template>
  <span v-if="stages.length" class="signal-wrap">
    <button
      ref="chipEl"
      class="signal-chip"
      :class="`tier-${format.tier}`"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="inline ? 'signal-drawer' : undefined"
      :title="t('signal.title')"
      @click="open = !open"
    >
      <span class="codec">{{ chipLabel }}</span>
      <span v-if="format.tier === 'hires'" class="hires-dot" aria-hidden="true"></span>
    </button>
    <Popover v-if="!inline" v-model:open="open" :anchor="chipEl" placement="top">
      <p class="signal-title t-caption">{{ t("signal.title") }}</p>
      <ol class="stages">
        <li v-for="s in stages" :key="s.id" class="stage">
          <span class="stage-node" aria-hidden="true"></span>
          <span class="stage-label">{{ t(s.labelKey) }}</span>
          <span class="stage-value t-mono">
            {{ s.value }}
            <small v-if="s.note" class="stage-note">{{ s.note }}</small>
            <small v-else-if="s.noteKey" class="stage-note">{{ t(s.noteKey, { pct: s.notePct }) }}</small>
          </span>
        </li>
      </ol>
    </Popover>
  </span>
</template>

<script setup>
import { ref } from "vue"
import { useI18n } from "vue-i18n"
import { useSignalStages } from "../../utils/useSignalStages.js"
import Popover from "./Popover.vue"

// inline: the parent owns the path readout (the player bar draws it inside itself),
// so the chip only toggles `open` instead of raising its own popover.
defineProps({ inline: { type: Boolean, default: false } })
const open = defineModel("open", { type: Boolean, default: false })

const { t } = useI18n()
const chipEl = ref(null)
const { format, chipLabel, stages } = useSignalStages()
</script>

<style scoped>
.signal-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  letter-spacing: 0.06em;
  color: var(--text-secondary);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.signal-chip:hover {
  color: var(--text-primary);
  border-color: var(--text-tertiary);
}

.signal-chip[aria-expanded="true"] {
  color: var(--text-primary);
  background: var(--surface-2);
}

.tier-lossless {
  color: var(--meter-low);
  border-color: color-mix(in srgb, var(--meter-low) 45%, transparent);
}

.tier-hires {
  color: var(--meter-mid);
  border-color: color-mix(in srgb, var(--meter-mid) 55%, transparent);
}

.hires-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.signal-title {
  margin: 0 0 var(--space-2);
  text-transform: uppercase;
}

/* A vertical signal line with a node per stage: source -> (EQ) -> output */
.stages {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.stage {
  --stage-line: 1.4rem;
  position: relative;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: start;
  column-gap: var(--space-3);
  padding: var(--space-2) 0;
  font-size: var(--font-size-sm);
}

.stage + .stage {
  border-top: 1px solid var(--border-subtle);
}

.stage-node {
  /* centre on the first text line, not the whole (possibly taller) row */
  margin-top: calc((var(--stage-line) - 7px) / 2);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
}

.stage-label {
  color: var(--text-secondary);
  line-height: var(--stage-line);
}

.stage-value {
  color: var(--text-primary);
  text-align: right;
  font-size: var(--font-size-sm);
  line-height: var(--stage-line);
}

.stage-note {
  display: block;
  color: var(--text-tertiary);
  font-size: var(--font-size-xs);
}
</style>
