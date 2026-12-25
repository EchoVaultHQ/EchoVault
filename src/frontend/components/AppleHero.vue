<template>
  <DetailHeader
    class="apple-hero"
    title-class="hero-title"
    :title="detail.name"
    :kicker="kindLabel"
    :subtitle="detail.subtitle || ''"
    :cover="detail.cover || ''"
  >
    <template #art>
      <Cover :src="coverUrl" :alt="detail.name" :size="232" :radius="round ? 'full' : 'lg'" :thumb-width="384" />
    </template>
    <template v-if="tracks.length" #meta>
      <span>{{ t("tracks.count", tracks.length) }}</span>
      <span v-if="totalLength">· {{ totalLength }}</span>
      <span class="quality">AAC</span>
    </template>
    <template v-if="tracks.length" #actions>
      <BaseButton class="hero-play" variant="primary" size="lg" @click="emit('play')">
        <Play :size="18" fill="currentColor" aria-hidden="true" />{{ t("apple.playAll") }}
      </BaseButton>
      <BaseButton v-if="tracks.length > 1" class="hero-shuffle" size="lg" @click="emit('shuffle')">
        <Shuffle :size="18" aria-hidden="true" />{{ t("apple.shuffle") }}
      </BaseButton>
    </template>
  </DetailHeader>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Play, Shuffle } from "@lucide/vue"
import { formatTotalDuration } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import DetailHeader from "./ui/DetailHeader.vue"
import BaseButton from "./ui/BaseButton.vue"

const props = defineProps({
  detail: { type: Object, required: true },
  tracks: { type: Array, default: () => [] },
  kind: { type: String, default: "album" }, // album | playlist | artist
})
const emit = defineEmits(["play", "shuffle"])

const { t } = useI18n()

const round = computed(() => props.kind === "artist")
const kindLabel = computed(() => t(`apple.kind.${props.kind}`))
const coverUrl = computed(() => (props.detail.cover ? `echovault://${props.detail.cover}` : ""))

const totalLength = computed(() => {
  const secs = props.tracks.reduce((n, x) => n + (Number(x.duration) || 0), 0)
  return secs > 0 ? formatTotalDuration(secs) : ""
})
</script>

<style scoped>


.quality {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-size: var(--font-size-xs);
  font-weight: 600;
}

</style>
