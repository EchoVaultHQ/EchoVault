<template>
  <section v-if="results.length" class="results" :aria-label="t('enhanceStudio.results')">
    <h2 class="results-title">{{ t("enhanceStudio.results") }}</h2>
    <ul class="results-list">
      <li v-for="job in results" :key="job.id" class="result" data-result>
        <Cover class="art" :src="coverUrl(job)" :alt="job.title" :size="48" :thumb-width="96" />
        <div class="text">
          <span class="title">{{ job.title }}</span>
          <span class="artist">{{ job.artist }}</span>
        </div>
        <div class="actions">
          <BaseButton size="sm" variant="primary" data-action="play" @click="play(job)">
            {{ t("enhanceStudio.play") }}
          </BaseButton>
          <BaseButton
            size="sm"
            variant="secondary"
            data-action="ab"
            :disabled="busy.has(job.id)"
            :aria-label="t('enhanceStudio.abLabel')"
            :title="t('enhanceStudio.abLabel')"
            @click="toggleAB(job)"
          >
            {{ sideOf(job) === "original" ? t("enhanceStudio.original") : t("enhanceStudio.enhanced") }}
          </BaseButton>
          <BaseButton size="sm" variant="ghost" data-action="playlist" @click="addToPlaylist(job)">
            {{ t("playlistPicker.title") }}
          </BaseButton>
          <BaseButton size="sm" variant="ghost" data-action="reveal" @click="reveal(job)">
            {{ t("enhanceStudio.reveal") }}
          </BaseButton>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, reactive, watch } from "vue"
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"
import Cover from "../ui/Cover.vue"
import { usePlayerStore } from "../../store/player.js"
import { usePlaylistPickerStore } from "../../store/playlistPicker.js"

const props = defineProps({
  jobs: { type: Array, default: () => [] },
})
const { t } = useI18n()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()

const results = computed(() => props.jobs.filter((j) => j.state === "done"))
// job id -> "original" | "enhanced"; only trusted while the player is on one of the job's files
const sides = reactive({})
const busy = reactive(new Set())

const sideOf = (job) => sides[job.id] || "enhanced"

// A/B swaps only change the audio source, never currentTrack. When the loaded
// track itself changes, the audio is that track's own file: all sides reset.
watch(
  () => player.currentTrack?.file_path,
  () => {
    for (const k of Object.keys(sides)) delete sides[k]
  },
)

function coverUrl(job) {
  const c = job.newTrack?.cover
  if (!c) return ""
  return c.startsWith("/") ? `echovault://${c}` : `echovault:///${c}`
}

function play(job) {
  delete sides[job.id]
  const track = job.newTrack ?? { title: job.title, artist: job.artist, file_path: job.outputPath }
  player.setTrack(track)
}

// playTrack resolves once the new media is playing (duration known), so
// seeking right after it is safe; false means the file could not be opened.
async function toggleAB(job) {
  const target = sideOf(job) === "enhanced" ? "original" : "enhanced"
  const path = target === "original" ? job.inputPath : job.outputPath
  const saved = player.currentTime
  busy.add(job.id)
  try {
    try {
      await window.api.getFileSize(path)
    } catch {
      window.api.showToast?.(t("enhanceStudio.abFailed"), "error")
      return
    }
    const started = await player.playTrack(path)
    if (!started) {
      window.api.showToast?.(t("enhanceStudio.abFailed"), "error")
      return
    }
    sides[job.id] = target
    player.seekTo(saved)
  } finally {
    busy.delete(job.id)
  }
}

function addToPlaylist(job) {
  picker.show(job.newTrack)
}

function reveal(job) {
  window.api.revealInFolder(job.outputPath)
}
</script>

<style scoped>
.results {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.results-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.5rem;
}
.results-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.result {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
  padding: var(--space-3) var(--space-4);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.art {
  flex: none;
}
.text {
  flex: 1 1 160px;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.title,
.artist {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.title {
  color: var(--text-primary);
  font-weight: 500;
}
.artist {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
