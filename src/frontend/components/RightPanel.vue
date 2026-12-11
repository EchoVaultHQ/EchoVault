<template>
  <aside v-if="layout.panel" class="right-panel">
    <div class="panel-inner">
      <header class="panel-header">
        <Tabs :model-value="layout.panel" :items="tabs" @update:model-value="layout.setPanel" />
        <button class="panel-close" :aria-label="t('panel.close')" :title="t('panel.close')" @click="layout.closePanel()">
          <X :size="18" />
        </button>
      </header>
      <div class="panel-body">
        <NowPlayingPanel v-if="layout.panel === 'now'" />
        <QueueSidebar v-else-if="layout.panel === 'queue'" embedded :show-queue="true" />
        <LyricsPanel v-else-if="layout.panel === 'lyrics'" embedded />
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { X } from "@lucide/vue"
import { useLayoutStore } from "../store/layout.js"
import Tabs from "./ui/Tabs.vue"
import NowPlayingPanel from "./NowPlayingPanel.vue"
import QueueSidebar from "./QueueSidebar.vue"
import LyricsPanel from "./LyricsPanel.vue"

const { t } = useI18n()
const layout = useLayoutStore()

const tabs = computed(() => [
  { id: "now", label: t("panel.nowPlaying") },
  { id: "queue", label: t("panel.queue") },
  { id: "lyrics", label: t("panel.lyrics") },
])
</script>

<style scoped>
.right-panel {
  min-width: 0;
  height: 100%;
  overflow: hidden;
  border-left: 1px solid var(--border-subtle);
  background: var(--surface-1);
}

/* Fixed width so the grid column animation reveals the panel without reflowing it */
.panel-inner {
  width: var(--panel-inner-w, 380px);
  height: 100%;
  display: flex;
  flex-direction: column;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  flex-shrink: 0;
}

.panel-close {
  display: flex;
  padding: 6px;
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.panel-close:hover {
  background: var(--accent-soft);
  color: var(--text-primary);
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
