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
      <span class="note">{{ t("enhanceStudio.outputNote") }}</span>
    </div>

    <div class="field">
      <label class="label" for="enh-playlist">{{ t("enhanceStudio.playlistLabel") }}</label>
      <div class="playlist-row">
        <Select
          id="enh-playlist"
          class="select"
          data-field="playlist"
          :model-value="playlistId ?? ''"
          :options="playlistOptions"
          :aria-label="t('enhanceStudio.playlistLabel')"
          @update:model-value="onPlaylist"
        />
        <form v-if="creating" class="new-form" @submit.prevent="submitNew">
          <input
            ref="nameInput"
            v-model="newName"
            class="new-input"
            type="text"
            :placeholder="t('enhanceStudio.newPlaylistName')"
            :aria-label="t('enhanceStudio.newPlaylistName')"
            @keydown.esc.prevent="cancelNew"
          />
        </form>
        <BaseButton v-else size="sm" variant="ghost" data-action="new-playlist" @click="startNew">
          {{ t("enhanceStudio.newPlaylist") }}
        </BaseButton>
      </div>
    </div>

    <EnhanceParallelPicker :model-value="concurrency" @update:model-value="$emit('update:concurrency', $event)" />
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue"
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"
import Select from "../ui/Select.vue"
import EnhanceParallelPicker from "./EnhanceParallelPicker.vue"

const props = defineProps({
  outputDir: { type: String, default: "" },
  playlists: { type: Array, default: () => [] },
  playlistId: { type: Number, default: null },
  concurrency: { type: Number, default: 1 },
})
const emit = defineEmits(["choose-folder", "update:playlistId", "update:concurrency", "create-playlist"])
const { t } = useI18n()

const creating = ref(false)
const newName = ref("")
const nameInput = ref(null)

const playlistOptions = computed(() => [
  { value: "", label: t("enhanceStudio.noPlaylist") },
  ...props.playlists.map((p) => ({ value: p.id, label: p.name })),
])

function onPlaylist(v) {
  emit("update:playlistId", v === "" ? null : Number(v))
}
async function startNew() {
  creating.value = true
  await nextTick()
  nameInput.value?.focus()
}
function cancelNew() {
  creating.value = false
  newName.value = ""
}
function submitNew() {
  const name = newName.value.trim()
  if (name) emit("create-playlist", name)
  cancelNew()
}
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
.label {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.note {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.folder-row,
.playlist-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  flex-wrap: wrap;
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
.select {
  min-width: 200px;
}
.new-input {
  min-height: 36px;
  min-width: 200px;
  padding: 0 var(--space-3);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}
.new-input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
