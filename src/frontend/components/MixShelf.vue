<template>
  <Shelf v-if="mixes.length" :title="t('smart.mixes')">
    <EntityCard
      v-for="(mix, i) in mixes"
      :key="mix.id"
      :title="mixTitle(t, mix.id)"
      :subtitle="t('tracks.count', mix.count)"
      :play-label="t('playlist.play')"
      :index="i"
      @open="open(mix)"
      @play="play(mix)"
    >
      <template #art>
        <span class="mix-art"><Wand2 :size="40" aria-hidden="true" /></span>
      </template>
    </EntityCard>
  </Shelf>
</template>

<script setup>
import { onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { Wand2 } from "@lucide/vue"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import { usePlayerStore } from "../store/player.js"
import { mixTitle } from "../utils/mixes.js"
import { attachCoverUrl } from "../utils/trackFormat.js"

const { t } = useI18n()
const router = useRouter()
const player = usePlayerStore()
const mixes = ref([])

const open = (mix) => router.push(`/playlists/${encodeURIComponent(mix.id)}`)

async function play(mix) {
  try {
    const tracks = (await window.api.getMixTracks(mix.id)).map(attachCoverUrl)
    if (!tracks.length) return
    player.clearQueue()
    player.queue = tracks
    player.queueSource = mix.id
    player.currentIndex = 0
    player.setTrack(player.queue[0], false)
  } catch (err) {
    window.api.error?.(`MixShelf :: play failed: ${err?.message ?? err}`)
    window.api.showToast?.(t("nav.playlistFailed"), "error")
  }
}

onMounted(async () => {
  try {
    mixes.value = (await window.api.getMixes()) ?? []
  } catch (err) {
    window.api.error?.(`MixShelf :: load failed: ${err?.message ?? err}`)
  }
})
</script>

<style scoped>
.mix-art {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  background: color-mix(in srgb, var(--accent) 30%, var(--surface-3));
  color: var(--text-primary);
}
</style>
