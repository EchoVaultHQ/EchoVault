<template>
  <span v-if="stages.length" class="signal-wrap">
    <button
      ref="chipEl"
      class="signal-chip"
      :class="`tier-${format.tier}`"
      :aria-expanded="open ? 'true' : 'false'"
      :title="t('signal.title')"
      @click="open = !open"
    >
      <span class="codec">{{ format.codec }}</span>
      <span v-if="format.tier === 'hires'" class="hires-dot" aria-hidden="true"></span>
    </button>
    <Popover v-model:open="open" :anchor="chipEl" placement="top">
      <p class="signal-title t-caption">{{ t("signal.title") }}</p>
      <ol class="stages">
        <li v-for="s in stages" :key="s.id" class="stage">
          <span class="stage-node" aria-hidden="true"></span>
          <span class="stage-label">{{ t(s.labelKey) }}</span>
          <span class="stage-value t-mono">
            {{ s.value }}
            <small v-if="s.note" class="stage-note">{{ s.note }}</small>
          </span>
        </li>
      </ol>
    </Popover>
  </span>
</template>

<script setup>
import { computed, ref } from "vue"
import { useI18n } from "vue-i18n"
import { usePlayerStore } from "../../store/player.js"
import { describeFormat } from "../../utils/audioFormat.js"
import { buildSignalPath } from "../../utils/signalPath.js"
import Popover from "./Popover.vue"

const { t } = useI18n()
const player = usePlayerStore()
const open = ref(false)
const chipEl = ref(null)

const format = computed(() => describeFormat(player.currentTrack))

const outputName = computed(() => {
  const device = player.outputDevices?.find((d) => d.deviceId === player.outputDeviceId)
  return player.outputDeviceId && device?.label ? device.label : t("signal.defaultDevice")
})

const stages = computed(() =>
  buildSignalPath(player.currentTrack, {
    eqEnabled: player.eqEnabled,
    eqPreset: player.eqPreset === "Custom" ? t("signal.customEq") : player.eqPreset,
    outputName: outputName.value,
    outputRate: player.outputSampleRate,
  })
)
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
  font-size: 0.68rem;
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
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
}

.stage-label {
  color: var(--text-secondary);
  line-height: var(--stage-line);
}

.stage-value {
  color: var(--text-primary);
  text-align: right;
  font-size: 0.78rem;
  line-height: var(--stage-line);
}

.stage-note {
  display: block;
  color: var(--text-tertiary);
  font-size: 0.68rem;
}
</style>
