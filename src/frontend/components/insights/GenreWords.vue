<template>
  <!-- type only: the more songs a genre has, the bigger its name -->
  <ul class="words">
    <li v-for="genre in genres" :key="genre.name">
      <button
        type="button"
        :class="{ playing: playing.includes(genre.name) }"
        :style="{ fontSize: `${sizeOf(genre)}rem` }"
        :aria-current="playing.includes(genre.name) ? 'true' : undefined"
        @click="emit('open', genre)"
      >
        <AudioLines v-if="playing.includes(genre.name)" :size="14" :aria-label="t('insights.nowPlaying')" />
        {{ genre.name }}<sup>{{ genre.count.toLocaleString(locale) }}</sup>
      </button>
    </li>
  </ul>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { AudioLines } from "@lucide/vue"

const props = defineProps({
  genres: { type: Array, required: true }, // [{ name, count }], largest first
  playing: { type: Array, default: () => [] },
})
const emit = defineEmits(["open"])
const { t, locale } = useI18n()

// the root keeps a big genre from shrinking all the others to the minimum
const sizeOf = (genre) => (1.125 + Math.sqrt(genre.count / props.genres[0].count) * 2.875).toFixed(3)
</script>

<style scoped>
.words {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-1) var(--space-4);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
}
li {
  max-width: 100%;
}
button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-primary);
  font-family: var(--font-display);
  line-height: 1.25;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
button:hover {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
button.playing {
  color: var(--accent);
}
sup {
  margin-left: 3px;
  color: var(--text-secondary);
  font-family: var(--font-ui);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}
</style>
