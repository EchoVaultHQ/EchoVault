<template>
  <span v-if="info.tier !== 'unknown'" class="format-badge" :class="[`tier-${info.tier}`, { quiet }]">
    <span class="label">{{ codec ? info.codec : info.label }}</span>
    <span v-if="info.detail" class="detail t-mono">{{ info.detail }}</span>
  </span>
</template>

<script setup>
import { computed } from "vue"
import { describeFormat } from "../../utils/audioFormat.js"

const props = defineProps({
  track: { type: Object, default: null },
  // Show the codec ("FLAC", "MP3") instead of the tier word ("Lossless", "Lossy").
  codec: { type: Boolean, default: false },
  // Lists: plain lossless is the baseline, so it stays neutral and only exceptions
  // (hi-res) carry color. Keeps colour meaningful in a library where most files match.
  quiet: { type: Boolean, default: false },
})
const info = computed(() => describeFormat(props.track))
</script>

<style scoped>
.format-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
  white-space: nowrap;
}

.detail {
  font-weight: 400;
  text-transform: none;
  color: var(--text-tertiary);
}

.tier-lossless {
  color: var(--meter-low);
  border-color: color-mix(in srgb, var(--meter-low) 45%, transparent);
}

.tier-lossless.quiet {
  color: var(--text-secondary);
  border-color: var(--border-strong);
}

.tier-hires {
  color: var(--meter-mid);
  border-color: color-mix(in srgb, var(--meter-mid) 55%, transparent);
  background: color-mix(in srgb, var(--meter-mid) 10%, transparent);
}
</style>
