<template>
  <div class="output-bar">
    <div class="field folder">
      <span class="label">{{ t("enhanceStudio.outputFolder") }}</span>
      <div class="folder-row">
        <span class="path" :title="outputDir">{{ outputDir }}</span>
        <BaseButton size="sm" variant="secondary" data-action="choose-folder" @click="$emit('choose-folder')">
          {{ t("enhanceStudio.change") }}
        </BaseButton>
      </div>
    </div>
    <label class="field">
      <span class="label">{{ t("enhanceStudio.addToPlaylist") }}</span>
      <select class="select" :value="playlistId ?? ''" @change="onPlaylist">
        <option value="">{{ t("enhanceStudio.enhancedOnly") }}</option>
        <option v-for="p in playlists" :key="p.id" :value="String(p.id)">{{ p.name }}</option>
      </select>
    </label>
    <div class="field">
      <span id="enh-parallel-label" class="label">{{ t("enhanceStudio.parallel") }}</span>
      <div class="segmented" role="radiogroup" aria-labelledby="enh-parallel-label">
        <button
          v-for="n in [1, 2]"
          :key="n"
          type="button"
          role="radio"
          class="seg"
          :aria-checked="concurrency === n ? 'true' : 'false'"
          :class="{ on: concurrency === n }"
          @click="$emit('update:concurrency', n)"
        >
          {{ n }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"

defineProps({
  outputDir: { type: String, default: "" },
  playlists: { type: Array, default: () => [] },
  playlistId: { type: Number, default: null },
  concurrency: { type: Number, default: 1 },
})
const emit = defineEmits(["choose-folder", "update:playlistId", "update:concurrency"])
const { t } = useI18n()

function onPlaylist(e) {
  const v = e.target.value
  emit("update:playlistId", v === "" ? null : Number(v))
}
</script>

<style scoped>
.output-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  align-items: flex-end;
  padding: var(--space-3) var(--space-4);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1, 4px);
  min-width: 0;
}
.folder {
  flex: 1 1 260px;
}
.label {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.folder-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}
.path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
.select {
  padding: 7px 12px;
  background: var(--surface-2);
  color: var(--text-primary);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
}
.select:focus-visible {
  outline: 1px solid var(--accent);
}
.segmented {
  display: inline-flex;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  overflow: hidden;
}
.seg {
  padding: 6px 16px;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}
.seg.on {
  background: var(--accent);
  color: var(--accent-contrast);
}
</style>
