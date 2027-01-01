<template>
  <div v-if="tracks.length" class="bulk-bar" role="toolbar" :aria-label="t('songs.bulk.label')">
    <span class="bulk-count" aria-live="polite">{{ t("songs.selected", { count: tracks.length }) }}</span>
    <BaseButton size="sm" @click="player.enqueueMany(tracks, { next: true })">
      <ListStart :size="14" /> {{ t("trackList.playNext") }}
    </BaseButton>
    <BaseButton size="sm" @click="player.enqueueMany(tracks)">
      <ListEnd :size="14" /> {{ t("trackList.addToQueue") }}
    </BaseButton>
    <BaseButton size="sm" @click="picker.show(tracks)">
      <ListPlus :size="14" /> {{ t("songs.bulk.addToPlaylist") }}
    </BaseButton>
    <BaseButton v-if="editable.length" size="sm" @click="tagEditor.show(editable)">
      <Pencil :size="14" /> {{ t("tagEditor.heading") }} ({{ editable.length }})
    </BaseButton>
    <BaseButton size="sm" @click="likeSelected">
      <Heart :size="14" /> {{ t("songs.bulk.like") }}
    </BaseButton>
    <BaseButton
      size="sm"
      :disabled="!enhanceable.length"
      :title="enhanceable.length ? undefined : t('songs.bulk.enhanceNone')"
      @click="enhanceSelected"
    >
      <Sparkles :size="14" /> {{ t("songs.bulk.enhance") }} ({{ enhanceable.length }})
    </BaseButton>
    <BaseButton size="sm" variant="ghost" :aria-label="t('songs.clearSelection')" @click="emit('clear')">
      <X :size="14" />
    </BaseButton>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { ListStart, ListEnd, ListPlus, Heart, Sparkles, X, Pencil } from "@lucide/vue"
import BaseButton from "./ui/BaseButton.vue"
import { usePlayerStore } from "../store/player.js"
import { useEnhanceStore } from "../store/enhance.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { useTagEditorStore } from "../store/tagEditor.js"
import { canEditTags } from "../../shared/tagEditing.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"

const props = defineProps({ tracks: { type: Array, required: true } })
const emit = defineEmits(["clear"])

const { t } = useI18n()
const player = usePlayerStore()
const enhance = useEnhanceStore()
const enhanceQueue = useEnhanceQueueStore()
const picker = usePlaylistPickerStore()
const tagEditor = useTagEditorStore()
const editable = computed(() => props.tracks.filter(canEditTags))

const enhanceable = computed(() =>
  props.tracks.filter(
    (x) =>
      getEnhanceEligibility(x, {
        platformSupported: enhanceQueue.engine?.supported !== false,
        busy: enhance.isEnhancing(x.id),
      }).ok
  )
)

async function likeSelected() {
  const todo = props.tracks.filter((x) => !x.isLiked)
  let done = 0
  try {
    for (const track of todo) {
      await window.api.toggleLike(track.id, true)
      track.isLiked = true
      done++
    }
  } catch (err) {
    window.api.error?.(`selection :: like failed: ${err?.message ?? err}`)
    window.api.showToast?.(t("nav.playlistFailed"), "error")
  }
  if (done) {
    player.notifyLikedChange()
    window.api.showToast?.(t("home.likedCount", { count: done }), "success")
  }
}

function enhanceSelected() {
  for (const track of enhanceable.value) enhance.enhance(track)
}
</script>

<style scoped>
/* Sticks to the bottom of the scrolling page while a selection exists */
.bulk-bar {
  position: sticky;
  bottom: var(--space-4);
  z-index: 5;
  align-self: center;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-xl);
  background: var(--surface-glass);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  animation: rise-in var(--dur-base) var(--ease-out);
}

.bulk-count {
  padding-right: var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.bulk-bar {
  flex-wrap: wrap;
  justify-content: center;
}
</style>
