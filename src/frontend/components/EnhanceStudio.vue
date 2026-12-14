<template>
  <div class="enhance-studio">
    <PageHeader :title="t('enhanceStudio.title')" :meta="meta">
      <template #actions>
        <span v-if="store.running" class="overall">
          {{ t("enhanceStudio.overall", { pct: Math.round(store.overallPct) }) }} · {{ t("enhanceStudio.progressOf", { done: doneCount, total: totalCount }) }}<template v-if="etaText"> · {{ t("enhanceStudio.etaAbout", { time: etaText }) }}</template>
        </span>
        <BaseButton v-if="hasActive" variant="ghost" size="sm" data-action="cancel-all" @click="cancelAll">
          {{ t("enhanceStudio.cancelAll") }}
        </BaseButton>
        <BaseButton v-if="failedCount" variant="ghost" size="sm" data-action="retry-failed" @click="store.retryFailed()">
          {{ t("enhanceStudio.retryFailed") }} ({{ failedCount }})
        </BaseButton>
        <BaseButton v-if="hasFinished" variant="ghost" size="sm" data-action="clear-finished" @click="store.clearFinished()">
          {{ t("enhanceStudio.clearFinished") }}
        </BaseButton>
        <BaseButton variant="primary" size="md" data-action="start" :disabled="!canStart" @click="store.start()">
          {{ t("enhanceStudio.start") }}
        </BaseButton>
      </template>
    </PageHeader>
    <p class="studio-sub">{{ t("enhanceStudio.subtitle") }}</p>

    <p class="sr-only" role="status" aria-live="polite" data-testid="status">{{ announcement }}</p>

    <EnhanceEngineCard
      v-if="engineState !== 'ready'"
      :state="engineState"
      :total-bytes="store.engine.totalBytes"
      :pct="store.engine.download?.pct ?? null"
      :message="store.engine.download?.message ?? ''"
      @download="store.downloadEngine()"
    />
    <p v-else class="engine-ready" data-testid="engine-ready">
      <Check :size="14" aria-hidden="true" />
      {{ t("enhanceStudio.engine.readyShort") }} · {{ t("enhanceStudio.engine.ready.desc") }}
    </p>

    <EnhanceDropZone @files="addFiles($event)" @pick="pickFiles()" @folder="pickFolder()" @library="libraryOpen = true" />
    <p class="time-hint">{{ t("enhanceStudio.timeHint") }}</p>

    <section v-if="store.rejected.length" class="rejected glass-card" data-testid="rejected">
      <div class="rejected-head">
        <h2 class="section-title">{{ t("enhanceStudio.rejectedTitle") }}</h2>
        <BaseButton size="sm" variant="ghost" data-action="dismiss-rejected" @click="store.dismissRejected()">
          {{ t("enhanceStudio.dismiss") }}
        </BaseButton>
      </div>
      <p v-for="(r, i) in batchRejections" :key="'b' + i" class="rejected-batch">{{ reasonText(r.reason) }}</p>
      <ul class="rejected-list">
        <li v-for="(r, i) in fileRejections" :key="i">
          <span class="rejected-name">{{ baseName(r.path ?? r.name ?? r.title) }}</span>
          <span class="rejected-reason">{{ reasonText(r.reason) }}</span>
        </li>
      </ul>
    </section>

    <section v-if="hasQueue" class="queue">
      <h2 class="section-title">{{ t("enhanceStudio.queueTitle") }}</h2>
      <ul class="queue-list">
        <EnhanceQueueRow
          v-for="(job, i) in queueJobs"
          :key="job.id"
          :job="job"
          :index="i"
          @cancel="store.cancel($event)"
          @retry="store.retry($event)"
          @remove="store.remove($event)"
        />
      </ul>
    </section>

    <EnhanceResults :jobs="store.jobs" />

    <section class="settings">
      <button
        type="button"
        class="settings-toggle"
        data-action="toggle-settings"
        :aria-expanded="settingsOpen ? 'true' : 'false'"
        aria-controls="enh-settings"
        @click="settingsOpen = !settingsOpen"
      >
        <ChevronRight class="chev" :class="{ open: settingsOpen }" :size="18" aria-hidden="true" />
        <span>{{ t("enhanceStudio.settings") }}</span>
        <span class="settings-sum mono">{{ settingsSummary }}</span>
      </button>
      <EnhanceOutputBar
        v-if="settingsOpen"
        id="enh-settings"
        :output-dir="store.outputDir ?? ''"
        :playlists="playlistsStore.playlists"
        :playlist-id="store.playlistId"
        :concurrency="store.concurrency"
        @choose-folder="store.chooseOutputFolder()"
        @update:playlist-id="store.setPlaylistId($event)"
        @update:concurrency="store.setConcurrency($event)"
        @create-playlist="createPlaylist"
      />
    </section>

    <div v-if="dragging" class="drop-overlay" aria-hidden="true">{{ t("enhanceStudio.dropOverlay") }}</div>

    <EnhanceLibraryPicker v-if="libraryOpen" @close="libraryOpen = false" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from "vue"
import { useI18n } from "vue-i18n"
import { Check, ChevronRight } from "@lucide/vue"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import EnhanceEngineCard from "./enhance/EnhanceEngineCard.vue"
import EnhanceDropZone from "./enhance/EnhanceDropZone.vue"
import EnhanceOutputBar from "./enhance/EnhanceOutputBar.vue"
import EnhanceQueueRow from "./enhance/EnhanceQueueRow.vue"
import EnhanceResults from "./enhance/EnhanceResults.vue"
import EnhanceLibraryPicker from "./enhance/EnhanceLibraryPicker.vue"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { formatEta } from "../utils/etaFormat.js"

const { t, te } = useI18n()
const store = useEnhanceQueueStore()
const playlistsStore = usePlaylistsStore()
const libraryOpen = ref(false)
const settingsOpen = ref(false)
const dragging = ref(false)
const announcement = ref("")

// full-page drop affordance: the drop zone owns the actual drop, this only shows it
let dragDepth = 0
const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files")
function onDragEnter(e) {
  if (!hasFiles(e)) return
  dragDepth++
  dragging.value = true
}
function onDragLeave(e) {
  if (!hasFiles(e)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}
function endDrag() {
  dragDepth = 0
  dragging.value = false
}

onMounted(() => {
  store.init()
  store.refreshEngine()
  playlistsStore.loadPlaylists()
  window.addEventListener("dragenter", onDragEnter)
  window.addEventListener("dragleave", onDragLeave)
  window.addEventListener("drop", endDrag)
  window.addEventListener("dragend", endDrag)
})
onBeforeUnmount(() => {
  window.removeEventListener("dragenter", onDragEnter)
  window.removeEventListener("dragleave", onDragLeave)
  window.removeEventListener("drop", endDrag)
  window.removeEventListener("dragend", endDrag)
})

const unsupported = computed(() => store.engine.supported === false)
const queuedCount = computed(() => store.jobs.filter((j) => j.state === "queued").length)
// done jobs live under "Finished", not in the queue
const queueJobs = computed(() => store.jobs.filter((j) => j.state !== "done"))
const hasQueue = computed(() => queueJobs.value.length > 0)
const hasActive = computed(() => store.jobs.some((j) => j.state === "queued" || j.state === "running"))
const hasFinished = computed(() => store.jobs.some((j) => j.state === "done" || j.state === "error" || j.state === "canceled"))
const doneCount = computed(() => store.jobs.filter((j) => j.state === "done").length)
const failedCount = computed(() => store.jobs.filter((j) => j.state === "error").length)
const totalCount = computed(() => store.jobs.filter((j) => j.state !== "canceled").length)
const canStart = computed(() => !unsupported.value && !store.running && queuedCount.value > 0)

const engineState = computed(() => {
  if (unsupported.value) return "unsupported"
  if (store.engine.download) return "downloading"
  if (!store.engine.checked) return "checking"
  if (store.engine.ready) return "ready"
  return store.engine.error ? "error" : "missing"
})

const addFiles = (files) => store.addFiles(files)
const pickFiles = () => store.pickFiles()
async function pickFolder() {
  const res = await store.pickFolder()
  if (!res || res.success === false) return
  const n = res.accepted?.length ?? 0
  toast(n ? t("enhanceStudio.folderAdded", { n }, n) : t("enhanceStudio.folderNone"))
}

function toast(message, action) {
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type: "info", action } }))
}

// Cancelling a batch is easy to do by accident and loses progress: say so and offer Undo.
async function cancelAll() {
  const ids = await store.cancelAll()
  if (!ids?.length) return
  toast(t("enhanceStudio.canceledCount", { count: ids.length }), {
    label: t("enhanceStudio.undo"),
    handler: () => Promise.all(ids.map((id) => store.retry(id))),
  })
}

// Polite announcements: milestones only, never every progress tick.
watch(
  () => [store.running, doneCount.value, failedCount.value],
  ([running, done, failed], [wasRunning] = []) => {
    if (running) announcement.value = t("enhanceStudio.statusRunning", { done, total: totalCount.value })
    else if (wasRunning) announcement.value = t("enhanceStudio.statusFinished", { done, failed })
  },
)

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

const settingsSummary = computed(() => {
  const folder = String(store.outputDir ?? "").split(/[\\/]/).filter(Boolean).pop() ?? ""
  const level = t(`enhanceStudio.parallelLevels.${store.concurrency}`)
  return [folder, level].filter(Boolean).join(" · ")
})

const etaText = computed(() => formatEta(store.etaSec))

const baseName = (p) => String(p ?? "").split(/[\\/]/).pop()
// batch-level reasons (e.g. a truncated folder) have no file to name
const batchRejections = computed(() => store.rejected.filter((r) => r.reason === "truncated"))
const fileRejections = computed(() => store.rejected.filter((r) => r.reason !== "truncated"))
const reasonText = (code) => (te(`enhanceStudio.reasons.${code}`) ? t(`enhanceStudio.reasons.${code}`) : t("enhanceStudio.reasons.unreadable"))
</script>

<style scoped>
.enhance-studio {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6, 24px) var(--space-8, 32px);
  min-width: 0;
}
.enhance-studio :deep(.page-header) {
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}
.studio-sub {
  margin: 0;
  max-width: 56ch;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.engine-ready {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-secondary);
}
.time-hint {
  margin: calc(var(--space-2) * -1) 0 0;
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}
.section-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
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
.rejected-batch {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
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
.overall {
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.settings {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.settings-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: 0;
  background: none;
  border: none;
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}
.settings-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}
.settings-sum {
  color: var(--text-secondary);
  font-size: var(--font-size-xs);
}
.mono {
  font-family: var(--font-mono);
}
.chev {
  color: var(--text-secondary);
  transition: transform var(--dur-fast) var(--ease-out);
}
.chev.open {
  transform: rotate(90deg);
}
.drop-overlay {
  position: fixed;
  inset: var(--gutter, 8px);
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--surface-0) 80%, transparent);
  border: 2px dashed var(--accent);
  border-radius: var(--radius-lg);
  font-family: var(--font-display);
  font-size: var(--font-size-xl);
  color: var(--text-primary);
  pointer-events: none;
}
</style>
