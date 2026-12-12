<template>
  <Transition name="rpanel">
    <aside v-if="layout.panel" class="right-panel">
      <div class="panel-inner">
        <header class="panel-header">
          <Tabs :model-value="shown" :items="tabs" @update:model-value="layout.setPanel" />
          <button class="panel-close" :aria-label="t('panel.close')" :title="t('panel.close')" @click="layout.closePanel()">
            <X :size="18" />
          </button>
        </header>
        <div class="panel-body">
          <Transition name="pane" mode="out-in">
            <NowPlayingPanel v-if="shown === 'now'" key="now" />
            <QueueSidebar v-else-if="shown === 'queue'" key="queue" embedded :show-queue="true" />
            <LyricsPanel v-else-if="shown === 'lyrics'" key="lyrics" embedded />
          </Transition>
        </div>
      </div>
    </aside>
  </Transition>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { X } from "@lucide/vue"
import { useLayoutStore } from "../store/layout.js"
import Tabs from "./ui/Tabs.vue"
import NowPlayingPanel from "./NowPlayingPanel.vue"
import QueueSidebar from "./QueueSidebar.vue"
import LyricsPanel from "./LyricsPanel.vue"

const { t } = useI18n()
const layout = useLayoutStore()

// Keep showing the last open panel while the aside plays its leave animation
// (layout.panel is already null by then).
const shown = ref(layout.panel)
watch(
  () => layout.panel,
  (p) => {
    if (p) shown.value = p
  }
)

const tabs = computed(() => [
  { id: "now", label: t("panel.nowPlaying") },
  { id: "queue", label: t("panel.queue") },
  { id: "lyrics", label: t("panel.lyrics") },
])
</script>

<style scoped>
.right-panel {
  min-width: 0;
  overflow: hidden;
  /* the grid column resizes every frame; keep that reflow out of the contents */
  contain: layout paint;
}

/* Open/close: the card glides in from the right while the grid column opens,
   and eases out the same way on close (the aside stays mounted for the leave). */
.rpanel-enter-active,
.rpanel-leave-active {
  transition:
    opacity calc(var(--dur-slow) * 0.9) var(--ease-out),
    transform calc(var(--dur-slow) * 1.1) var(--ease-out);
  will-change: transform, opacity;
}

.rpanel-enter-from,
.rpanel-leave-to {
  opacity: 0;
  transform: translateX(32px);
}

/* Switching tabs: quick cross-slide */
.pane-enter-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-slow) var(--ease-out);
}

.pane-leave-active {
  transition: opacity var(--dur-instant) var(--ease-in-out);
}

.pane-enter-from {
  opacity: 0;
  transform: translateX(14px);
}

.pane-leave-to {
  opacity: 0;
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
