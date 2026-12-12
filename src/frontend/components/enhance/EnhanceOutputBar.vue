<template>
  <div class="output-bar glass-card" style="--card-i: 2">
    <div class="field folder">
      <span class="label">{{ t("enhanceStudio.outputFolder") }}</span>
      <div class="folder-row">
        <span class="path" :title="outputDir">{{ outputDir }}</span>
        <BaseButton size="sm" variant="secondary" data-action="choose-folder" @click="$emit('choose-folder')">
          {{ t("enhanceStudio.change") }}
        </BaseButton>
      </div>
    </div>
    <EnhancePlaylistStrip
      class="wide"
      :playlists="playlists"
      :model-value="playlistId"
      @update:model-value="$emit('update:playlistId', $event)"
      @create="$emit('create-playlist', $event)"
    />
    <EnhanceParallelPicker
      class="wide"
      :model-value="concurrency"
      @update:model-value="$emit('update:concurrency', $event)"
    />
  </div>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"
import EnhancePlaylistStrip from "./EnhancePlaylistStrip.vue"
import EnhanceParallelPicker from "./EnhanceParallelPicker.vue"

defineProps({
  outputDir: { type: String, default: "" },
  playlists: { type: Array, default: () => [] },
  playlistId: { type: Number, default: null },
  concurrency: { type: Number, default: 1 },
})
defineEmits(["choose-folder", "update:playlistId", "update:concurrency", "create-playlist"])
const { t } = useI18n()
</script>

<style scoped>
.output-bar {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1, 4px);
  min-width: 0;
}
.folder {
  flex: 0 0 auto;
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
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
</style>
