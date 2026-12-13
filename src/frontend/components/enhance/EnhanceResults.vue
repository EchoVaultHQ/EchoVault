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
          <span class="facts mono">
            <span class="recon" :title="t('enhanceStudio.reconstructedHint')">{{ t("enhanceStudio.reconstructed") }}</span>
            MP3 → FLAC<template v-if="sizeText(job)"> · {{ sizeText(job) }}</template>
          </span>
        </div>
        <div class="actions">
          <BaseButton size="sm" variant="primary" data-action="play" @click="play(job)">
            {{ t("enhanceStudio.play") }}
          </BaseButton>
          <div class="ab" role="group" :aria-label="t('enhanceStudio.abLabel')" :title="t('enhanceStudio.abNotMatched')">
            <button
              type="button"
              class="ab-seg"
              data-action="ab"
              data-side="original"
              :aria-pressed="sideOf(job) === 'original' ? 'true' : 'false'"
              :disabled="busy.has(job.id)"
              @click="setSide(job, 'original')"
            >
              {{ t("enhanceStudio.original") }}
            </button>
            <button
              type="button"
              class="ab-seg"
              data-action="ab"
              data-side="enhanced"
              :aria-pressed="sideOf(job) === 'enhanced' ? 'true' : 'false'"
              :disabled="busy.has(job.id)"
              @click="setSide(job, 'enhanced')"
            >
              {{ t("enhanceStudio.enhanced") }}
            </button>
          </div>
          <BaseButton size="sm" variant="ghost" data-action="playlist" @click="addToPlaylist(job)">
            {{ t("playlistPicker.title") }}
          </BaseButton>
          <BaseButton size="sm" variant="ghost" data-action="reveal" @click="reveal(job)">
            {{ t("enhanceStudio.reveal") }}
          </BaseButton>
        </div>
        <EnhanceSpectrum v-if="job.inputPath && job.outputPath" :original-path="job.inputPath" :output-path="job.outputPath" />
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
import EnhanceSpectrum from "./EnhanceSpectrum.vue"
import { usePlayerStore } from "../../store/player.js"
import { usePlaylistPickerStore } from "../../store/playlistPicker.js"

const props = defineProps({
  jobs: { type: Array, default: () => [] },
  defaultOpen: { type: Boolean, default: true },
})
const { t } = useI18n()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()

// open by default: the payoff of a run should not hide behind a disclosure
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

const outSizes = reactive({})
function sizeText(job) {
  const out = outSizes[job.id]
  if (out == null && job.outputPath) {
    outSizes[job.id] = 0
    Promise.resolve(window.api.getFileSize?.(job.outputPath))
      .then((n) => (outSizes[job.id] = Number(n) || 0))
      .catch(() => (outSizes[job.id] = 0))
  }
  if (!out || !job.sizeBytes) return ""
  const mb = (b) => `${(b / (1024 * 1024)).toFixed(1)} MB`
  return t("enhanceStudio.sizeChange", { from: mb(job.sizeBytes), to: mb(out) })
}

function setSide(job, target) {
  if (sideOf(job) === target) return
  return switchSide(job, target)
}

// playTrack resolves once the new media is playing (duration known), so
// seeking right after it is safe; false means the file could not be opened.
async function switchSide(job, target) {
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
  font-size: var(--font-size-xl);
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
  align-items: center;
  gap: var(--space-2);
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.recon {
  padding: 0 6px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  color: var(--text-primary);
}
.ab {
  display: inline-flex;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  overflow: hidden;
}
.ab-seg {
  min-height: 32px;
  padding: 0 var(--space-3);
  background: none;
  border: none;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}
.ab-seg[aria-pressed="true"] {
  background: var(--surface-3);
  color: var(--text-primary);
}
.ab-seg:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.ab-seg:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
