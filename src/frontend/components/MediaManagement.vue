<template>
  <div class="media-page">
    <div class="media-header glow-hero has-shader">
      <ShaderBackground variant="aurora" :intensity="0.3" />
      <div class="media-header-text">
        <p class="media-eyebrow">{{ t("media.eyebrow") }}</p>
        <h1 class="media-title">{{ t("media.title") }}</h1>
        <p class="media-subtitle">{{ t("media.subtitle") }}</p>
        <div class="media-stats-row">
          <span class="stat-item">
            <strong class="stat-value">{{ folderCount }}</strong>
            <span class="stat-label">{{ t("library.folders") }}</span>
          </span>
          <span class="stat-item">
            <strong class="stat-value">{{ totalTracks }}</strong>
            <span class="stat-label">{{ t("labels.tracks") }}</span>
          </span>
          <span v-if="lastScannedLabel" class="stat-item stat-muted">
            {{ t("media.lastScanned", { time: lastScannedLabel }) }}
          </span>
        </div>
      </div>

      <div class="media-controls" v-if="folders.length > 0">
        <div class="view-toggle">
          <button
            :class="['toggle-btn', { active: viewMode === 'grid' }]"
            @click="viewMode = 'grid'"
            :title="t('media.gridView')"
          >
            <i class="fas fa-th-large"></i>
          </button>
          <button
            :class="['toggle-btn', { active: viewMode === 'list' }]"
            @click="viewMode = 'list'"
            :title="t('media.listView')"
          >
            <i class="fas fa-bars"></i>
          </button>
        </div>

        <button class="btn-outline" @click="rescanLibrary" :disabled="scanStore.isScanning">
          <span v-if="!scanStore.isScanning">
            <i class="fas fa-sync-alt"></i> {{ t("home.rescan") }}
          </span>
          <span v-else class="scanning">
            <span class="spinner"></span> {{ t("media.scanning") }}
          </span>
        </button>

        <button class="accent-btn" @click="addFolder" :disabled="scanStore.isScanning">
          <i class="fas fa-plus btn-icon"></i>
          {{ t("home.import.addFolder") }}
        </button>
      </div>
      <button v-else class="accent-btn" @click="addFolder" :disabled="scanStore.isScanning">
        <i class="fas fa-plus btn-icon"></i>
        {{ t("home.import.addFolder") }}
      </button>
    </div>

    <!-- Scan Progress -->
    <div v-if="scanStore.isScanning" class="scan-progress-panel">
      <div class="scan-progress-row">
        <div class="scan-progress-track">
          <div class="scan-progress-fill" :style="{ width: scanStore.progress.pct + '%' }"></div>
        </div>
        <span class="scan-progress-pct">{{ scanStore.progress.pct }}%</span>
      </div>
      <div class="scan-progress-status">
        <span v-if="scanStore.progress.total">
          {{ t("media.scanningProgress", { current: scanStore.progress.current, total: scanStore.progress.total }) }}
        </span>
        <span v-else>{{ t("media.scanningPreparing") }}</span>
        <span v-if="scanStore.progress.message" class="scan-progress-file"> — {{ scanStore.progress.message }}</span>
      </div>
    </div>

    <!-- Grid View -->
    <div v-if="viewMode === 'grid' && folders.length > 0" class="folder-grid">
      <div v-for="folder in paginatedFolders" :key="folder.id" class="folder-card">
        <div class="folder-card-top">
          <div class="folder-icon-tile"><i class="fas fa-folder"></i></div>
          <button
            class="folder-card-delete"
            @click="removeFolder(folder.path)"
            :disabled="removingFolders.has(folder.path) || scanStore.isFolderScanning(folder.path)"
            :title="t('table.removeFolder')"
          >
            <span v-if="removingFolders.has(folder.path)" class="spinner"></span>
            <i v-else class="fas fa-trash-can"></i>
          </button>
        </div>
        <div class="folder-card-name" :title="folder.path">
          {{ getFolderName(folder.path) }}
        </div>
        <div class="folder-card-path">{{ folder.path }}</div>
        <span v-if="scanStore.isFolderScanning(folder.path)" class="folder-scanning-badge">
          <span class="spinner"></span> {{ t("media.scanning") }}
        </span>
        <div class="folder-card-divider"></div>
        <div class="folder-card-footer">
          <span>{{ folder.trackCount || 0 }} {{ t("labels.tracks") }}</span>
          <span>{{ formatSize(folder.totalSize) }}</span>
        </div>
      </div>
    </div>

    <!-- List View -->
    <div v-if="viewMode === 'list' && folders.length > 0" class="folder-table-wrapper">
      <table class="folder-table">
        <thead>
          <tr>
            <th>{{ t("table.folderHeader") }}</th>
            <th class="col-tracks">{{ t("media.tracksHeader") }}</th>
            <th class="col-size">{{ t("media.sizeHeader") }}</th>
            <th class="col-actions"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="folder in paginatedFolders" :key="folder.id" class="folder-row">
            <td>
              <div class="folder-row-info">
                <div class="folder-icon-tile"><i class="fas fa-folder"></i></div>
                <div>
                  <div class="folder-row-name">{{ getFolderName(folder.path) }}</div>
                  <div class="folder-row-path">{{ folder.path }}</div>
                  <span v-if="scanStore.isFolderScanning(folder.path)" class="folder-scanning-badge">
                    <span class="spinner"></span> {{ t("media.scanning") }}
                  </span>
                </div>
              </div>
            </td>
            <td class="col-tracks">{{ folder.trackCount || 0 }}</td>
            <td class="col-size">{{ formatSize(folder.totalSize) }}</td>
            <td class="col-actions">
              <button
                class="folder-row-delete"
                @click="removeFolder(folder.path)"
                :disabled="removingFolders.has(folder.path) || scanStore.isFolderScanning(folder.path)"
                :title="t('table.removeFolder')"
              >
                <span v-if="removingFolders.has(folder.path)" class="spinner"></span>
                <i v-else class="fas fa-trash-can"></i>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Empty State -->
    <div v-if="folders.length === 0" class="folder-empty-state">
      <div class="empty-icon"><i class="fas fa-music"></i></div>
      <div class="empty-text">{{ t("home.emptyCollection") }}</div>
      <div class="empty-subtext">{{ t("library.addFolderCta") }}</div>
    </div>

    <!-- Pagination -->
    <div v-if="totalFolderPages > 1" class="pagination">
      <button class="page-btn" @click="currentPage--" :disabled="currentPage === 1">
        <i class="fas fa-chevron-left"></i>
      </button>
      <span class="page-info">Page {{ currentPage }} of {{ totalFolderPages }}</span>
      <button
        class="page-btn"
        @click="currentPage++"
        :disabled="currentPage === totalFolderPages"
      >
        <i class="fas fa-chevron-right"></i>
      </button>
    </div>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useLibraryScanStore } from "../store/libraryScan.js"

const { t } = useI18n()
const scanStore = useLibraryScanStore()

const folders = ref([])
const viewMode = ref("grid")
const currentPage = ref(1)
const itemsPerPage = ref(12)
const lastScannedAt = ref(null)
const removingFolders = ref(new Set())

const totalFolderPages = computed(() =>
  Math.ceil(folders.value.length / itemsPerPage.value)
)

const paginatedFolders = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage.value
  const end = start + itemsPerPage.value
  return folders.value.slice(start, end)
})

const folderCount = computed(() => folders.value.length)

const totalTracks = computed(() =>
  folders.value.reduce((sum, f) => sum + (f.trackCount || 0), 0)
)

function formatRelativeTime(sqliteDatetime) {
  if (!sqliteDatetime) return ""
  const then = new Date(sqliteDatetime.replace(" ", "T") + "Z").getTime()
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000))
  if (diffSec < 60) return t("labels.justNow")
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}h ago`
  const diffDay = Math.floor(diffHour / 24)
  return `${diffDay}d ago`
}

const lastScannedLabel = computed(() => formatRelativeTime(lastScannedAt.value))

function formatSize(bytes) {
  if (!bytes) return "0 MB"
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${Math.round(mb)} MB`
}

function getFolderName(path) {
  return path.split(/[/\\]/).pop() || path
}

async function loadFolders() {
  folders.value = await window.api.getFolders()
}

async function loadLastScanned() {
  lastScannedAt.value = await window.api.getLastScannedAt()
}

// Rescans (and small adds) can finish before the bar has a chance to animate -
// keep the panel visible for at least this long so it doesn't just flash.
const MIN_SCAN_DISPLAY_MS = 600

async function waitMinDuration(startedAt, minMs = MIN_SCAN_DISPLAY_MS) {
  const remaining = minMs - (Date.now() - startedAt)
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
}

async function addFolder() {
  const startedAt = Date.now()
  scanStore.start("add")
  try {
    folders.value = await window.api.addFolder()
    currentPage.value = 1
    await loadLastScanned()
  } finally {
    await waitMinDuration(startedAt)
    scanStore.clear()
  }
}

async function removeFolder(path) {
  removingFolders.value.add(path)
  try {
    folders.value = await window.api.removeFolder(path)
    if (paginatedFolders.value.length === 0 && currentPage.value > 1) {
      currentPage.value--
    }
  } finally {
    removingFolders.value.delete(path)
  }
}

async function rescanLibrary() {
  const startedAt = Date.now()
  scanStore.start("rescan")
  try {
    folders.value = await window.api.rescanLibrary()
    await loadLastScanned()
    window.api.showToast?.(t("media.rescanComplete"), "success")
  } finally {
    await waitMinDuration(startedAt)
    scanStore.clear()
  }
}

onMounted(() => {
  loadFolders()
  loadLastScanned()
})
</script>

<style scoped>
.media-page {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

/* Header: glow hero that bleeds to the card edge */
.media-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: var(--space-4);
  flex-wrap: wrap;
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) var(--space-5);
  padding: var(--space-6) var(--space-5) var(--space-5);
}

.media-eyebrow {
  margin: 0 0 var(--space-2);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.media-title {
  margin: 0 0 var(--space-2);
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.25rem, 3.6vw, 3.25rem);
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.media-subtitle {
  margin: 0 0 var(--space-3);
  max-width: 46ch;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.media-stats-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

/* stats become mono pills */
.stat-item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 12px;
  border-radius: var(--radius-full);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
}

.stat-value {
  color: var(--text-primary);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.stat-label,
.stat-muted {
  color: var(--text-tertiary);
}

.stat-muted {
  background: transparent;
  box-shadow: none;
  padding-left: 4px;
}

.media-controls {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}

/* Buttons: portfolio pills */
.accent-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 18px;
  border: none;
  border-radius: var(--radius-full);
  background: var(--accent);
  color: var(--accent-contrast);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  transition: transform var(--dur-base) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.accent-btn:hover:not(:disabled) {
  background: var(--accent-hover);
  transform: translateY(-2px);
}

.accent-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.accent-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-icon {
  font-size: 0.85rem;
}

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 16px;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  cursor: pointer;
  transition: transform var(--dur-base) var(--ease-out), background var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-base) var(--ease-out);
}

.btn-outline:hover:not(:disabled) {
  background: var(--surface-2);
  box-shadow: var(--shadow-float);
  transform: translateY(-2px);
}

.btn-outline:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-outline:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* View toggle: segmented pill */
.view-toggle {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-full);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.toggle-btn {
  display: grid;
  place-items: center;
  padding: 6px 12px;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.85rem;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.toggle-btn:hover {
  color: var(--text-primary);
}

.toggle-btn:active {
  transform: scale(0.92);
}

.toggle-btn.active {
  background: var(--surface-3);
  color: var(--text-primary);
  box-shadow: var(--shadow-raised);
}

/* Folder grid view */
.folder-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-3);
  margin-bottom: var(--space-6);
}

.folder-card {
  position: relative;
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  transition: transform var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.folder-card:nth-child(2) { animation-delay: 40ms; }
.folder-card:nth-child(3) { animation-delay: 80ms; }
.folder-card:nth-child(4) { animation-delay: 120ms; }
.folder-card:nth-child(5) { animation-delay: 160ms; }
.folder-card:nth-child(n + 6) { animation-delay: 200ms; }

.folder-card:hover {
  background: var(--surface-2);
  box-shadow: var(--shadow-float);
  transform: translateY(-3px);
}

.folder-card-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}

.folder-icon-tile {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface-0));
  color: var(--accent);
  font-size: var(--font-size-base);
  transition: transform var(--dur-base) var(--ease-spring);
}

.folder-card:hover .folder-icon-tile {
  transform: scale(1.1) rotate(-6deg);
}

/* delete stays out of the way until the card is hovered */
.folder-card-delete,
.folder-row-delete {
  padding: 7px;
  border: none;
  border-radius: var(--radius-md);
  background: none;
  color: var(--text-tertiary);
  font-size: 0.85rem;
  cursor: pointer;
  transition: opacity var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}

.folder-card-delete {
  opacity: 0;
}

.folder-card:hover .folder-card-delete,
.folder-card-delete:focus-visible,
.folder-card-delete:disabled {
  opacity: 1;
}

.folder-card-delete:hover,
.folder-row-delete:hover {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.folder-card-name {
  margin-top: var(--space-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.folder-card-path {
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.folder-card-divider {
  height: 1px;
  margin: var(--space-3) 0;
  background: linear-gradient(90deg, var(--border-strong), transparent);
}

.folder-card-footer {
  display: flex;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

/* Folder list view */
.folder-table-wrapper {
  margin-bottom: var(--space-6);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  overflow: hidden;
}

.folder-table {
  width: 100%;
  border-collapse: collapse;
}

.folder-table th {
  padding: var(--space-3) var(--space-4);
  text-align: left;
  border-bottom: 1px solid var(--border-subtle);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: lowercase;
  color: var(--text-tertiary);
}

.folder-table td {
  padding: var(--space-3) var(--space-4);
  text-align: left;
}

.folder-row {
  transition: background var(--dur-fast) var(--ease-out);
  animation: fade-in var(--dur-slow) var(--ease-out) backwards;
}

.folder-row:nth-child(2) { animation-delay: 30ms; }
.folder-row:nth-child(3) { animation-delay: 60ms; }
.folder-row:nth-child(4) { animation-delay: 90ms; }
.folder-row:nth-child(n + 5) { animation-delay: 120ms; }

.folder-row:not(:last-child) td {
  border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 70%, transparent);
}

.folder-row:hover {
  background: var(--surface-2);
}

.col-tracks,
.col-size {
  width: 120px;
  text-align: right !important;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.col-actions {
  width: 50px;
  text-align: center !important;
}

.folder-row-info {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.folder-row-name {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-primary);
}

.folder-row-path {
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

/* Empty state */
.folder-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-8) var(--space-5);
  text-align: center;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.folder-empty-state .empty-icon {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  margin-bottom: var(--space-3);
  border-radius: var(--radius-xl);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  color: var(--text-secondary);
  font-size: 1.5rem;
}

.folder-empty-state .empty-text {
  font-family: var(--font-display);
  font-size: 1.75rem;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.folder-empty-state .empty-subtext {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

/* Pagination */
.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-4) 0 var(--space-6);
}

.page-btn {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 50%;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-size: 0.8rem;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-spring);
}

.page-btn:hover:not(:disabled) {
  background: var(--surface-3);
}

.page-btn:active:not(:disabled) {
  transform: scale(0.9);
}

.page-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.page-info {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.scanning {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/* Scan progress: a card with a slim bar */
.scan-progress-panel {
  margin-bottom: var(--space-5);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
}

.scan-progress-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.scan-progress-track {
  flex: 1;
  height: 4px;
  border-radius: 4px;
  background: var(--surface-3);
  overflow: hidden;
}

.scan-progress-fill {
  height: 100%;
  border-radius: 4px;
  background: var(--accent);
  transition: width var(--dur-base) var(--ease-out);
}

.scan-progress-pct {
  min-width: 2.75em;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.scan-progress-status {
  margin-top: var(--space-2);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.scan-progress-file {
  color: var(--text-secondary);
}

.folder-scanning-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: var(--space-2);
  padding: 2px 10px;
  border-radius: var(--radius-full);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
}

.spinner {
  width: 13px;
  height: 13px;
  border: 2px solid var(--border-strong);
  border-top-color: var(--text-primary);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 768px) {
  .media-header {
    flex-direction: column;
    align-items: flex-start;
  }

  .folder-grid {
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  }
}
</style>
