<template>
  <div class="enhance-studio">
    <div class="studio-hero glow-hero has-shader">
    <ShaderBackground variant="aurora" :intensity="0.25" />
    <PageHeader :title="t('enhanceStudio.title')" :meta="meta">
      <template #actions>
        <BaseButton
          v-if="hasQueue"
          variant="ghost"
          size="sm"
          data-action="cancel-all"
          :disabled="!hasActive"
          @click="store.cancelAll()"
        >
          {{ t("enhanceStudio.cancelAll") }}
        </BaseButton>
        <BaseButton
          v-if="hasFinished"
          variant="ghost"
          size="sm"
          data-action="clear-finished"
          @click="store.clearFinished()"
        >
          {{ t("enhanceStudio.clearFinished") }}
        </BaseButton>
      </template>
    </PageHeader>
    <p class="studio-sub">{{ t("enhanceStudio.subtitle") }}</p>
    </div>

    <EnhanceEngineCard
      :state="engineState"
      :total-bytes="store.engine.totalBytes"
      :pct="store.engine.download?.pct ?? null"
      :message="store.engine.download?.message ?? ''"
      @download="store.start()"
    />

    <EnhanceDropZone @files="store.addFiles($event)" @pick="store.pickFiles()" @library="libraryOpen = true" />

    <EnhanceOutputBar
      :output-dir="store.outputDir ?? ''"
      :playlists="playlistsStore.playlists"
      :playlist-id="store.playlistId"
      :concurrency="store.concurrency"
      @choose-folder="store.chooseOutputFolder()"
      @update:playlist-id="store.setPlaylistId($event)"
      @update:concurrency="store.setConcurrency($event)"
      @create-playlist="createPlaylist"
    />

    <section v-if="store.rejected.length" class="rejected glass-card" data-testid="rejected">
      <div class="rejected-head">
        <h2 class="section-title">{{ t("enhanceStudio.rejectedTitle") }}</h2>
        <BaseButton size="sm" variant="ghost" data-action="dismiss-rejected" @click="store.dismissRejected()">
          {{ t("enhanceStudio.dismiss") }}
        </BaseButton>
      </div>
      <ul class="rejected-list">
        <li v-for="(r, i) in store.rejected" :key="i">
          <span class="rejected-name">{{ baseName(r.path ?? r.name ?? r.title) }}</span>
          <span class="rejected-reason">{{ reasonText(r.reason) }}</span>
        </li>
      </ul>
    </section>

    <section v-if="hasQueue" class="queue">
      <h2 class="section-title">{{ t("enhanceStudio.queueTitle") }}</h2>
      <ul class="queue-list">
        <EnhanceQueueRow
          v-for="(job, i) in store.jobs"
          :key="job.id"
          :job="job"
          :index="i"
          @cancel="store.cancel($event)"
          @retry="store.retry($event)"
          @remove="store.remove($event)"
        />
      </ul>
    </section>

    <div class="start-row">
      <button
        type="button"
        class="start-btn"
        data-action="start"
        :disabled="!canStart"
        @click="store.start()"
      >
        {{ t("enhanceStudio.start") }}
      </button>
      <span v-if="store.running" class="overall">
        {{ t("enhanceStudio.overall", { pct: Math.round(store.overallPct) }) }}<template v-if="etaText"> · {{ t("enhanceStudio.eta", { time: etaText }) }}</template>
      </span>
    </div>

    <EnhanceResults :jobs="store.jobs" />

    <EnhanceLibraryPicker v-if="libraryOpen" @close="libraryOpen = false" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import PageHeader from "./ui/PageHeader.vue"
import ShaderBackground from "./ui/ShaderBackground.vue"
import BaseButton from "./ui/BaseButton.vue"
import EnhanceEngineCard from "./enhance/EnhanceEngineCard.vue"
import EnhanceDropZone from "./enhance/EnhanceDropZone.vue"
import EnhanceOutputBar from "./enhance/EnhanceOutputBar.vue"
import EnhanceQueueRow from "./enhance/EnhanceQueueRow.vue"
import EnhanceResults from "./enhance/EnhanceResults.vue"
import EnhanceLibraryPicker from "./enhance/EnhanceLibraryPicker.vue"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { usePlaylistsStore } from "../store/playlists.js"

const { t, te } = useI18n()
const store = useEnhanceQueueStore()
const playlistsStore = usePlaylistsStore()
const libraryOpen = ref(false)

onMounted(() => {
  store.init()
  store.refreshEngine()
  playlistsStore.loadPlaylists()
})

const unsupported = computed(() => store.engine.supported === false)
const queuedCount = computed(() => store.jobs.filter((j) => j.state === "queued").length)
const hasQueue = computed(() => store.jobs.some((j) => j.state !== "done"))
const hasActive = computed(() => store.jobs.some((j) => j.state === "queued" || j.state === "running"))
const hasFinished = computed(() => store.jobs.some((j) => j.state === "done" || j.state === "error" || j.state === "canceled"))
const canStart = computed(() => !unsupported.value && !store.running && queuedCount.value > 0)

const engineState = computed(() => {
  if (unsupported.value) return "unsupported"
  if (store.engine.download) return "downloading"
  if (!store.engine.checked) return "checking"
  return store.engine.ready ? "ready" : "missing"
})

async function createPlaylist(name) {
  try {
    const created = await playlistsStore.createPlaylist(name)
    const id = created?.id ?? playlistsStore.playlists.find((p) => p.name === name)?.id
    if (id != null) store.setPlaylistId(Number(id))
  } catch (err) {
    window.api.error?.(`EnhanceStudio :: create playlist failed: ${err?.message ?? err}`)
  }
}

const meta = computed(() => {
  const state = unsupported.value
    ? t("enhanceStudio.unsupported")
    : store.engine.ready
      ? t("enhanceStudio.metaReady")
      : t("enhanceStudio.metaMissing")
  return `${state} · ${t("enhanceStudio.metaQueued", { count: queuedCount.value })}`
})

const etaText = computed(() => {
  const s = store.etaSec
  if (s == null) return ""
  const total = Math.max(0, Math.round(s))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
})

const baseName = (p) => String(p ?? "").split(/[\\/]/).pop()
const reasonText = (code) => (te(`enhanceStudio.reasons.${code}`) ? t(`enhanceStudio.reasons.${code}`) : t("enhanceStudio.reasons.unreadable"))
</script>

<style scoped>
.enhance-studio {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6, 24px) var(--space-8, 32px);
  min-width: 0;
}
.studio-hero {
  /* bleed to the shell card edge: cancel own padding plus .content-area's */
  margin: calc((var(--space-4) + var(--space-5)) * -1) calc((var(--space-6, 24px) + var(--space-5)) * -1) 0;
  padding: calc(var(--space-4) + var(--space-5)) calc(var(--space-6, 24px) + var(--space-5)) var(--space-2);
}
.studio-sub {
  margin: 0;
  max-width: 52ch;
  font-family: var(--font-display);
  font-style: italic;
  font-size: 1.125rem;
  line-height: 1.4;
  color: var(--text-secondary);
}
.section-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.5rem;
}
.rejected {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
}
.rejected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.rejected-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.rejected-list li {
  display: flex;
  gap: var(--space-3);
  justify-content: space-between;
  font-size: var(--font-size-sm);
}
.rejected-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
}
.rejected-reason {
  flex: none;
  color: var(--text-secondary);
}
.queue {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.queue-list {
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.start-row {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}
.start-btn {
  padding: 14px 32px;
  border: none;
  border-radius: var(--radius-full);
  background: var(--text-primary);
  color: var(--surface-0);
  font: inherit;
  font-weight: 600;
  letter-spacing: 0.01em;
  cursor: pointer;
  box-shadow: var(--elev-1);
  transition: transform var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.start-btn:hover:not(:disabled) {
  transform: translateY(-1px);
}
.start-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.start-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.start-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.overall {
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
@media (prefers-reduced-motion: reduce) {
  .start-btn:hover:not(:disabled) { transform: none; }
}
</style>
