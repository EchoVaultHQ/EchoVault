<template>
  <SettingsSection :title="t('settings.shortcuts.title')" :description="t('settings.shortcuts.description')">
    <template #actions>
      <div v-if="confirmingReset" class="reset-confirm" role="alert">
        <span>{{ t("settings.shortcuts.resetConfirm") }}</span>
        <BaseButton size="sm" variant="danger" @click="resetAll">{{ t("settings.shortcuts.resetYes") }}</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="confirmingReset = false">{{ t("settings.shortcuts.resetNo") }}</BaseButton>
      </div>
      <BaseButton v-else size="sm" variant="ghost" @click="confirmingReset = true">
        <RotateCcw :size="14" aria-hidden="true" />
        {{ t("settings.shortcuts.resetAll") }}
      </BaseButton>
    </template>

    <p class="sr-only" role="status">{{ capturingAction ? t("settings.shortcuts.captureHelp") : "" }}</p>

    <SettingCard
      id="setting-shortcuts-playback"
      :title="t('settings.shortcuts.playback.title')"
      :description="t('settings.shortcuts.playback.description')"
    >
      <template #icon><Keyboard :size="22" /></template>

      <ShortcutRow
        v-for="actionId in playbackActions"
        :key="actionId"
        :label="actionLabel(actionId)"
        :combo="shortcutsStore.keymap[actionId]"
        :capturing="capturingAction === actionId"
        :conflict="conflictFor(actionId)"
        @start="startCapture(actionId)"
        @capture="onCaptureKeydown($event, actionId)"
        @cancel="capturingAction = null"
        @overwrite="overwriteConflict"
        @dismiss="conflictInfo = null"
      />
    </SettingCard>

    <SettingCard
      id="setting-shortcuts-navigation"
      :title="t('settings.shortcuts.navigation.title')"
      :description="t('settings.shortcuts.navigation.description')"
    >
      <template #icon><MousePointer2 :size="22" /></template>

      <ShortcutRow
        v-for="actionId in navigationActions"
        :key="actionId"
        :label="actionLabel(actionId)"
        :combo="shortcutsStore.keymap[actionId]"
        :capturing="capturingAction === actionId"
        :conflict="conflictFor(actionId)"
        @start="startCapture(actionId)"
        @capture="onCaptureKeydown($event, actionId)"
        @cancel="capturingAction = null"
        @overwrite="overwriteConflict"
        @dismiss="conflictInfo = null"
      />
    </SettingCard>
  </SettingsSection>
</template>

<script setup>
import { ref } from "vue"
import { useI18n } from "vue-i18n"
import { Keyboard, MousePointer2, RotateCcw } from "@lucide/vue"
import { useShortcutsStore } from "../../store/shortcuts.js"
import { normalizeKeyEvent } from "../../utils/keyCombo.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"
import ShortcutRow from "./ShortcutRow.vue"

const { t } = useI18n()
const shortcutsStore = useShortcutsStore()

const playbackActions = [
  "playPause",
  "nextTrack",
  "previousTrack",
  "seekForward",
  "seekBackward",
  "volumeUp",
  "volumeDown",
  "muteToggle",
  "shuffleToggle",
  "repeatCycle",
]
const navigationActions = ["focusSearch", "goToHome", "goToSongs", "goToLibrary", "goToArtists", "goToPlaylists"]

const capturingAction = ref(null)
const conflictInfo = ref(null)
const confirmingReset = ref(false)

const actionLabel = (id) => t(`settings.shortcuts.actions.${id}`)

function conflictFor(actionId) {
  const c = conflictInfo.value
  if (!c || c.actionId !== actionId) return null
  return { combo: c.combo, actionLabel: actionLabel(c.conflictAction) }
}

function startCapture(actionId) {
  capturingAction.value = actionId
  conflictInfo.value = null
}

function onCaptureKeydown(e, actionId) {
  // A bare Tab leaves the control instead of being captured as a shortcut.
  if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    capturingAction.value = null
    return
  }
  e.preventDefault()
  e.stopPropagation()
  if (e.key === "Escape") {
    capturingAction.value = null
    return
  }
  if (e.key === "Backspace" || e.key === "Delete") {
    shortcutsStore.clearShortcut(actionId)
    capturingAction.value = null
    return
  }
  const combo = normalizeKeyEvent(e)
  if (!combo) return
  const result = shortcutsStore.setShortcut(actionId, combo)
  if (!result.ok) {
    conflictInfo.value = { actionId, combo, conflictAction: result.conflictAction }
  } else {
    capturingAction.value = null
  }
}

function overwriteConflict() {
  const { actionId, combo } = conflictInfo.value
  shortcutsStore.setShortcut(actionId, combo, { force: true })
  conflictInfo.value = null
  capturingAction.value = null
}

function resetAll() {
  confirmingReset.value = false
  conflictInfo.value = null
  shortcutsStore.resetToDefaults()
}
</script>

<style scoped>
.reset-confirm {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
</style>
