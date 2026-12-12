<template>
  <section v-if="results.length" class="results" :aria-label="t('enhanceStudio.results')">
    <h2 class="results-title">
      <button
        type="button"
        class="toggle"
        data-action="toggle-results"
        :aria-expanded="open ? 'true' : 'false'"
        aria-controls="enh-results-list"
        :title="open ? t('enhanceStudio.hideResults') : t('enhanceStudio.showResults')"
        @click="open = !open"
      >
        <ChevronRight class="chev" :class="{ open }" :size="20" aria-hidden="true" />
        <span>{{ t("enhanceStudio.results") }}</span>
        <span class="count mono">{{ results.length }}</span>
      </button>
    </h2>
    <ul v-if="open" id="enh-results-list" class="results-list">
      <li v-for="(job, i) in results" :key="job.id" class="result glass-card" :style="{ '--card-i': i }" data-result>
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
import { computed, reactive, ref, watch } from "vue"
import { ChevronRight } from "@lucide/vue"
import { useI18n } from "vue-i18n"
import BaseButton from "../ui/BaseButton.vue"
import Cover from "../ui/Cover.vue"
import { usePlayerStore } from "../../store/player.js"
import { usePlaylistPickerStore } from "../../store/playlistPicker.js"

const props = defineProps({
  jobs: { type: Array, default: () => [] },
  defaultOpen: { type: Boolean, default: false },
})
const { t } = useI18n()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()

// collapsed by default; the header shows how many tracks are waiting inside
const open = ref(props.defaultOpen)
const results = computed(() => props.jobs.filter((j) => j.state === "done"))
// job id -> "original" | "enhanced"; all sides reset whenever the loaded track changes (see the watch below)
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
.toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: 0;
  background: none;
  border: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}
.chev {
  color: var(--text-secondary);
  transition: transform var(--dur-fast) var(--ease-out);
}
.chev.open {
  transform: rotate(90deg);
}
.count {
  padding: 2px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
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
