<template>
  <div class="media-page">
    <PageHeader :title="t('media.title')" :meta="meta">
      <template #actions>
        <BaseButton v-if="scanStore.isScanning" variant="ghost" size="sm" data-action="cancel-scan" :disabled="canceling" @click="cancelScan">
          {{ canceling ? t("media.canceling") : t("media.cancelScan") }}
        </BaseButton>
        <BaseButton v-if="folders.length" variant="secondary" size="sm" data-action="rescan-all" :disabled="scanStore.isScanning" @click="rescanLibrary">
          {{ t("media.rescanAll") }}
        </BaseButton>
        <BaseButton variant="primary" size="md" data-action="add-folder" :disabled="scanStore.isScanning" @click="addFolder">
          <Plus :size="16" aria-hidden="true" />
          {{ t("home.import.addFolder") }}
        </BaseButton>
      </template>
    </PageHeader>
    <p class="media-sub">{{ t("media.subtitle") }}</p>

    <!-- Scan progress: a labelled progress bar plus a polite status line -->
    <div v-if="scanStore.isScanning" class="scan-panel" data-testid="scan-progress">
      <div class="scan-row">
        <div
          class="scan-track"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="scanStore.progress.total ? scanStore.progress.pct : undefined"
          :aria-label="t('media.scanning')"
        >
          <div class="scan-fill" :style="{ transform: `scaleX(${(scanStore.progress.pct || 0) / 100})` }"></div>
        </div>
        <span class="scan-pct">{{ scanStore.progress.pct }}%</span>
      </div>
      <div class="scan-status" role="status" aria-live="polite">
        <span v-if="scanStore.progress.total">
          {{ t("media.scanningProgress", { current: scanStore.progress.current, total: scanStore.progress.total }) }}
        </span>
        <span v-else>{{ t("media.scanningPreparing") }}</span>
        <span v-if="scanStore.progress.message" class="scan-file" :title="scanStore.progress.message">{{ scanStore.progress.message }}</span>
      </div>
    </div>

    <!-- Outcome of the last scan and any overlap notices: stays until dismissed -->
    <section v-if="scanStore.result || scanStore.warnings.length" class="result glass-card" role="status" data-testid="scan-result">
      <div class="result-head">
        <h2 class="result-title">
          <Check v-if="scanStore.result && !scanStore.result.canceled" :size="16" aria-hidden="true" />
          <TriangleAlert v-else :size="16" aria-hidden="true" />
          {{ scanStore.result?.canceled ? t("media.result.canceled") : t("media.result.done") }}
        </h2>
        <BaseButton size="sm" variant="ghost" data-action="dismiss-result" @click="scanStore.dismissResult()">
          {{ t("media.result.dismiss") }}
        </BaseButton>
      </div>
      <p v-if="scanStore.result" class="result-line">
        {{ t("media.result.body", { checked: scanStore.result.checked, added: scanStore.result.added }) }}
      </p>
      <p v-for="u in scanStore.result?.unreachable ?? []" :key="u.path" class="result-line warn">
        {{ t("media.result.unreachable", { path: u.path, reason: t(`media.health.${u.health}`) }) }}
      </p>
      <p v-for="w in scanStore.warnings" :key="w.path + w.kind" class="result-line warn">
        {{ t(`media.warn.${w.kind}`, { path: w.path, other: w.other }) }}
      </p>
    </section>

    <!-- Toolbar -->
    <div v-if="folders.length" class="toolbar">
      <input
        v-model="query"
        class="filter"
        type="search"
        data-field="filter"
        :placeholder="t('media.filter')"
        :aria-label="t('media.filter')"
      />
      <div class="sort">
        <span class="sort-label" aria-hidden="true">{{ t("media.sortBy") }}</span>
        <Select
          v-model="sortKey"
          class="sort-select"
          data-field="sort"
          :options="sortOptions"
          :aria-label="t('media.sortBy')"
          @change="saveSort"
        />
      </div>
    </div>

    <div v-if="selected.size" class="bulk" role="toolbar" :aria-label="t('media.selected', { count: selected.size })">
      <span class="bulk-count">{{ t("media.selected", { count: selected.size }) }}</span>
      <BaseButton size="sm" variant="danger" data-action="remove-selected" :disabled="scanStore.isScanning" @click="askRemove([...selected])">
        {{ t("media.removeSelected") }}
      </BaseButton>
      <BaseButton size="sm" variant="ghost" data-action="clear-selection" @click="selected = new Set()">
        {{ t("media.clearSelection") }}
      </BaseButton>
    </div>

    <!-- Folder table -->
    <div v-if="visibleFolders.length" class="table-wrap">
      <table class="folder-table" :aria-rowcount="visibleFolders.length + 1">
        <thead>
          <tr>
            <th class="select-col">
              <input
                type="checkbox"
                data-field="select-all"
                :checked="allSelected"
                :aria-label="t('media.selectAll')"
                @change="toggleAll"
              />
            </th>
            <th>{{ t("media.col.folder") }}</th>
            <th class="col-formats">{{ t("media.col.formats") }}</th>
            <th class="col-loud num" :title="t('media.col.loudness')">{{ t("media.col.loudness") }}</th>
            <th class="col-tracks num">{{ t("media.col.tracks") }}</th>
            <th class="col-size num">{{ t("media.col.size") }}</th>
            <th class="col-scanned">{{ t("media.col.scanned") }}</th>
            <th class="col-actions"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="folder in visibleFolders" :key="folder.id" class="folder-row" :class="{ unhealthy: folder.health !== 'ok' }" data-folder-row>
            <td class="select-col">
              <input
                type="checkbox"
                :checked="selected.has(folder.path)"
                :aria-label="t('media.selectFolder', { name: nameOf(folder.path) })"
                @change="toggle(folder.path)"
              />
            </td>
            <td class="col-folder">
              <div class="folder-name" :title="folder.path">{{ nameOf(folder.path) }}</div>
              <div class="folder-path" :title="folder.path">{{ middleEllipsis(folder.path) }}</div>
              <p v-if="folder.health && folder.health !== 'ok'" class="health" data-testid="health">
                <TriangleAlert :size="12" aria-hidden="true" />
                {{ t(`media.health.${folder.health}`) }}
              </p>
              <p v-if="scanStore.isFolderScanning(folder.path)" class="scanning-badge">
                <span class="spinner" aria-hidden="true"></span> {{ t("media.scanning") }}
              </p>
            </td>
            <td class="col-formats">
              <div class="formats">
                <span v-if="folder.losslessCount">{{ t("media.formats.lossless", { count: folder.losslessCount }) }}</span>
                <span v-if="folder.lossyCount">{{ t("media.formats.lossy", { count: folder.lossyCount }) }}</span>
                <span v-if="folder.alacCount" class="alac">{{ t("media.formats.alac", { count: folder.alacCount }) }}</span>
                <span v-if="!folder.trackCount">—</span>
              </div>
            </td>
            <td class="col-loud num">{{ folder.trackCount ? `${folder.loudnessScanned || 0}/${folder.trackCount}` : "—" }}</td>
            <td class="col-tracks num">{{ folder.trackCount || 0 }}</td>
            <td class="col-size num">{{ formatSize(folder.totalSize) }}</td>
            <td class="col-scanned" :title="absolute(folder.last_scanned_at)">{{ scannedLabel(folder.last_scanned_at) }}</td>
            <td class="col-actions">
              <div class="row-actions">
                <IconButton
                  data-action="rescan"
                  :label="t('media.action.rescan', { name: nameOf(folder.path) })"
                  :disabled="scanStore.isScanning || folder.health !== 'ok'"
                  @click="rescanFolder(folder.path)"
                >
                  <RotateCw :size="16" aria-hidden="true" />
                </IconButton>
                <IconButton
                  data-action="reveal"
                  :label="t('media.action.reveal', { name: nameOf(folder.path) })"
                  :disabled="folder.health === 'missing'"
                  @click="reveal(folder.path)"
                >
                  <FolderOpen :size="16" aria-hidden="true" />
                </IconButton>
                <IconButton
                  data-action="remove"
                  :label="t('media.action.remove', { name: nameOf(folder.path) })"
                  :disabled="removing.has(folder.path) || scanStore.isScanning"
                  @click="askRemove([folder.path])"
                >
                  <Trash2 :size="16" aria-hidden="true" />
                </IconButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="folders.length" class="no-matches">{{ t("media.noMatches", { query }) }}</p>

    <EmptyState v-if="loaded && !folders.length" :title="t('media.empty.title')" :description="t('media.empty.desc')">
      <template #icon><FolderPlus :size="32" aria-hidden="true" /></template>
      <template #actions>
        <BaseButton variant="primary" data-action="add-folder-empty" :disabled="scanStore.isScanning" @click="addFolder">
          <Plus :size="16" aria-hidden="true" />
          {{ t("home.import.addFolder") }}
        </BaseButton>
      </template>
    </EmptyState>

    <!-- Removal confirmation -->
    <div v-if="confirm" class="scrim" @click.self="closeConfirm" @keydown.esc.prevent="closeConfirm">
      <div
        ref="dialogEl"
        class="dialog glass-card"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="'media-confirm-title'"
        @keydown="trapTab"
      >
        <h2 id="media-confirm-title" class="dialog-title">{{ t("media.confirm.title", confirm.paths.length) }}</h2>
        <ul class="dialog-paths">
          <li v-for="p in confirm.paths.slice(0, 4)" :key="p" :title="p">{{ nameOf(p) }}</li>
          <li v-if="confirm.paths.length > 4">+{{ confirm.paths.length - 4 }}</li>
        </ul>
        <p class="dialog-line">{{ t("media.confirm.tracks", confirm.impact.tracks) }}</p>
        <p v-if="confirm.impact.inPlaylists" class="dialog-line">{{ t("media.confirm.playlists", { count: confirm.impact.inPlaylists }) }}</p>
        <p v-if="confirm.impact.plays" class="dialog-line">{{ t("media.confirm.plays") }}</p>
        <p class="dialog-line safe">{{ t("media.confirm.files") }}</p>
        <div class="dialog-actions">
          <BaseButton ref="cancelBtn" variant="ghost" data-action="confirm-cancel" @click="closeConfirm">
            {{ t("media.confirm.cancel") }}
          </BaseButton>
          <BaseButton variant="danger" data-action="confirm-remove" :disabled="confirm.busy" @click="doRemove">
            {{ t("media.confirm.remove") }}
          </BaseButton>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { Check, FolderOpen, FolderPlus, Plus, RotateCw, Trash2, TriangleAlert } from "@lucide/vue"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import IconButton from "./ui/IconButton.vue"
import Select from "./ui/Select.vue"
import EmptyState from "./ui/EmptyState.vue"
import { useLibraryScanStore } from "../store/libraryScan.js"

const { t, locale } = useI18n()
const scanStore = useLibraryScanStore()

const SORT_KEYS = ["name", "tracks", "size", "scanned"]
const sortOptions = computed(() => SORT_KEYS.map((k) => ({ value: k, label: t(`media.sort.${k}`) })))
const SORT_STORAGE = "mediaFolderSort"

const folders = ref([])
const loaded = ref(false)
const query = ref("")
const sortKey = ref(readSort())
const selected = ref(new Set())
const removing = ref(new Set())
const canceling = ref(false)
const confirm = ref(null)
const dialogEl = ref(null)
const cancelBtn = ref(null)
let opener = null

function readSort() {
  try {
    const v = localStorage.getItem(SORT_STORAGE)
    return SORT_KEYS.includes(v) ? v : "name"
  } catch {
    return "name"
  }
}
function saveSort() {
  try {
    localStorage.setItem(SORT_STORAGE, sortKey.value)
  } catch {
    // storage unavailable: the choice just won't persist
  }
}

const nameOf = (p) => String(p).split(/[/\\]/).filter(Boolean).pop() || p
// keep both the drive/root and the folder name visible; the full path is in the tooltip
function middleEllipsis(p, max = 52) {
  if (p.length <= max) return p
  const head = Math.ceil((max - 1) * 0.4)
  const tail = max - 1 - head
  return `${p.slice(0, head)}…${p.slice(-tail)}`
}

function formatSize(bytes) {
  if (!bytes) return "—"
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${Math.max(1, Math.round(mb))} MB`
}

const parseDate = (s) => (s ? new Date(`${String(s).replace(" ", "T")}Z`) : null)
const absolute = (s) => parseDate(s)?.toLocaleString(locale.value) ?? ""
function scannedLabel(s) {
  const d = parseDate(s)
  if (!d) return t("media.neverScanned")
  const sec = Math.round((d.getTime() - Date.now()) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale.value, { numeric: "auto" })
  const abs = Math.abs(sec)
  if (abs < 60) return rtf.format(0, "second")
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute")
  if (abs < 86400) return rtf.format(Math.round(sec / 3600), "hour")
  if (abs < 86400 * 14) return rtf.format(Math.round(sec / 86400), "day")
  return rtf.format(Math.round(sec / (86400 * 7)), "week")
}

const totalTracks = computed(() => folders.value.reduce((s, f) => s + (f.trackCount || 0), 0))
const totalSize = computed(() => folders.value.reduce((s, f) => s + (f.totalSize || 0), 0))
const meta = computed(() =>
  folders.value.length
    ? [t("media.folders", folders.value.length), t("media.tracks", totalTracks.value), formatSize(totalSize.value)].join(" · ")
    : "",
)

const visibleFolders = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = q ? folders.value.filter((f) => f.path.toLowerCase().includes(q)) : [...folders.value]
  const by = {
    name: (a, b) => nameOf(a.path).localeCompare(nameOf(b.path), undefined, { numeric: true, sensitivity: "base" }),
    tracks: (a, b) => (b.trackCount || 0) - (a.trackCount || 0),
    size: (a, b) => (b.totalSize || 0) - (a.totalSize || 0),
    scanned: (a, b) => (parseDate(b.last_scanned_at)?.getTime() ?? 0) - (parseDate(a.last_scanned_at)?.getTime() ?? 0),
  }[sortKey.value]
  return list.sort(by)
})

const allSelected = computed(() => visibleFolders.value.length > 0 && visibleFolders.value.every((f) => selected.value.has(f.path)))
function toggle(p) {
  const next = new Set(selected.value)
  next.has(p) ? next.delete(p) : next.add(p)
  selected.value = next
}
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(visibleFolders.value.map((f) => f.path))
}

function toast(message, type = "error") {
  window.api.showToast?.(message, type)
}
function logError(where, err) {
  window.api.error?.(`MediaManagement :: ${where} failed: ${err?.message ?? err}`)
}

async function loadFolders() {
  try {
    folders.value = await window.api.getFolders()
  } catch (err) {
    logError("load folders", err)
  } finally {
    loaded.value = true
  }
}

// Rescans (and small adds) can finish before the bar has a chance to animate -
// keep the panel visible for at least this long so it doesn't just flash.
const MIN_SCAN_DISPLAY_MS = 600
async function waitMinDuration(startedAt) {
  const remaining = MIN_SCAN_DISPLAY_MS - (Date.now() - startedAt)
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
}

async function runScan(phase, call, failKey) {
  const startedAt = Date.now()
  scanStore.start(phase)
  canceling.value = false
  try {
    folders.value = await call()
  } catch (err) {
    logError(phase, err)
    toast(t(failKey))
  } finally {
    await waitMinDuration(startedAt)
    scanStore.clear()
    canceling.value = false
  }
}

const addFolder = () => runScan("add", () => window.api.addFolder(), "media.addFailed")
const rescanLibrary = () => runScan("rescan", () => window.api.rescanLibrary(), "media.scanFailed")
const rescanFolder = (p) => runScan("rescan", () => window.api.rescanFolder(p), "media.scanFailed")

async function cancelScan() {
  canceling.value = true
  await scanStore.cancel()
}

async function reveal(p) {
  try {
    const res = await window.api.revealFolder(p)
    if (res?.success === false) toast(t("media.health.unreadable"))
  } catch (err) {
    logError("reveal", err)
  }
}

// Removal always goes through a dialog that says what actually leaves the library.
async function askRemove(paths) {
  opener = document.activeElement
  const impact = { tracks: 0, plays: 0, inPlaylists: 0 }
  for (const p of paths) {
    try {
      const i = await window.api.getFolderRemovalImpact(p)
      impact.tracks += i?.tracks || 0
      impact.plays += i?.plays || 0
      impact.inPlaylists += i?.inPlaylists || 0
    } catch (err) {
      logError("removal impact", err)
    }
  }
  confirm.value = { paths, impact, busy: false }
  await nextTick()
  cancelBtn.value?.$el?.focus?.()
}

function closeConfirm() {
  confirm.value = null
  nextTick(() => opener?.focus?.())
}

function trapTab(e) {
  if (e.key !== "Tab") return
  const items = dialogEl.value?.querySelectorAll("button:not([disabled])")
  if (!items?.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

async function doRemove() {
  const { paths } = confirm.value
  confirm.value.busy = true
  let done = 0
  for (const p of paths) {
    removing.value.add(p)
    try {
      folders.value = await window.api.removeFolder(p)
      done++
    } catch (err) {
      logError("remove", err)
      toast(t("media.removeFailed"))
    } finally {
      removing.value.delete(p)
    }
  }
  selected.value = new Set([...selected.value].filter((p) => !paths.includes(p)))
  if (done) toast(t("media.removed", done), "success")
  closeConfirm()
}

// the absolute "scanned" tooltip and relative label should keep up while the page stays open
let tick = null
onMounted(() => {
  loadFolders()
  tick = setInterval(() => {
    folders.value = [...folders.value]
  }, 60000)
})
onBeforeUnmount(() => clearInterval(tick))
</script>

<style scoped>
.media-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6, 24px) var(--space-8, 32px);
  min-width: 0;
}
.media-page :deep(.page-header) {
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}
.media-sub {
  margin: 0;
  max-width: 64ch;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}

/* scan progress */
.scan-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.scan-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.scan-track {
  flex: 1;
  height: 4px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: var(--surface-3);
}
.scan-fill {
  height: 100%;
  background: var(--accent);
  transform-origin: left center;
  transition: transform var(--dur-base) var(--ease-out);
}
.scan-pct,
.scan-status {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.scan-status {
  display: flex;
  gap: var(--space-2);
  min-width: 0;
}
.scan-file {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-tertiary);
}

/* result */
.result {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) var(--space-4);
}
.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.result-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-lg);
}
.result-line {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.result-line.warn {
  color: var(--text-primary);
}

/* toolbar */
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.filter {
  min-height: 36px;
  padding: 0 var(--space-3);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}
.filter {
  flex: 1 1 220px;
  max-width: 360px;
}
.filter:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.sort {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.sort-label {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.bulk {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.bulk-count {
  margin-right: auto;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

/* table */
.table-wrap {
  container-type: inline-size;
  overflow-x: auto;
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.folder-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}
.folder-table th {
  padding: var(--space-2) var(--space-3);
  text-align: left;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 400;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}
.folder-table td {
  padding: var(--space-3);
  vertical-align: top;
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-primary);
}
.folder-row:last-child td {
  border-bottom: none;
}
.folder-row.unhealthy {
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.num {
  text-align: right !important;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.select-col {
  width: 36px;
}
.col-folder {
  min-width: 0;
  max-width: 0;
  width: 36%;
}
.folder-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.folder-path {
  overflow-wrap: anywhere;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.health {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-xs);
  color: var(--danger);
}
.scanning-badge {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-xs);
  color: var(--accent);
}
.formats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.alac {
  color: var(--text-primary);
}
.col-scanned {
  white-space: nowrap;
  color: var(--text-secondary);
}
.row-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-1);
}
.no-matches {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

/* narrow containers drop the least critical columns first */
@container (max-width: 880px) {
  .col-loud,
  .col-scanned {
    display: none;
  }
}
@container (max-width: 640px) {
  .col-formats,
  .col-size {
    display: none;
  }
}

/* confirm dialog */
.scrim {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  background: color-mix(in srgb, var(--surface-0) 72%, transparent);
}
.dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: min(460px, 100%);
  padding: var(--space-5);
  background: var(--surface-1);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-float);
}
.dialog-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
}
.dialog-paths {
  margin: 0;
  padding: 0;
  list-style: none;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
.dialog-line {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
.dialog-line.safe {
  color: var(--text-secondary);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--border-strong);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .spinner { animation: none; }
  .scan-fill { transition: none; }
}
:root[data-motion="reduced"] .spinner { animation: none; }
:root[data-motion="reduced"] .scan-fill { transition: none; }
</style>
