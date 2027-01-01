<template>
  <Transition name="update-banner">
    <aside v-if="visible" class="update-banner" role="status" aria-live="polite">
      <span class="update-banner-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 5v11" />
          <path d="m7 12 5 5 5-5" />
          <path d="M5 20h14" />
        </svg>
      </span>
      <span class="update-banner-text">{{
        updateStore.phase === "error" ? t("update.failed") : t("update.available", { version })
      }}</span>
      <div class="update-banner-actions">
        <BaseButton
          variant="primary"
          size="sm"
          :disabled="updateStore.phase === 'downloading'"
          @click="primary"
        >
          {{ t(primaryLabel) }}
        </BaseButton>
        <BaseButton variant="ghost" size="sm" @click="dismiss">
          {{ t("update.dismiss") }}
        </BaseButton>
      </div>
    </aside>
  </Transition>
</template>

<script setup>
import { ref, computed } from "vue"
import { useI18n } from "vue-i18n"
import { useUpdateStore } from "../store/update.js"
import BaseButton from "./ui/BaseButton.vue"

const { t } = useI18n()
const updateStore = useUpdateStore()

const DISMISSED_KEY = "echovault-dismissed-update"

const dismissedVersion = ref(localStorage.getItem(DISMISSED_KEY))
const version = computed(() => updateStore.version)
const visible = computed(
  () => updateStore.available && version.value !== dismissedVersion.value
)

const primaryLabel = computed(() => {
  if (updateStore.phase === "downloading") return "update.downloading"
  if (updateStore.phase === "ready") return "update.restart"
  return "update.download"
})

// Where the app can't update itself, or failed to, Download opens the release page.
function primary() {
  if (!updateStore.installable || updateStore.phase === "error") window.api.openExternal(updateStore.url)
  else if (updateStore.phase === "ready") window.api.installUpdate()
  else updateStore.download()
}

function dismiss() {
  dismissedVersion.value = version.value
  localStorage.setItem(DISMISSED_KEY, version.value)
}
</script>

<style scoped>
/* A glass card like the toast, below the search bar and out of the window
   controls' way. Every colour comes from the theme, so the text and both
   buttons keep their contrast in all of them. */
.update-banner {
  position: fixed;
  top: 52px;
  right: var(--space-5);
  z-index: var(--z-toast);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  max-width: min(500px, calc(100vw - 2 * var(--space-5)));
  padding: 10px 12px 10px 10px;
  border-radius: var(--radius-lg);
  background: var(--surface-glass);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  -webkit-app-region: no-drag;
}

.update-banner-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-0));
  color: var(--accent);
}

.update-banner-text {
  flex: 1 1 10rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.update-banner-actions {
  display: flex;
  gap: var(--space-2);
  margin-left: auto;
}

.update-banner-enter-active,
.update-banner-leave-active {
  transition: opacity var(--dur-base) var(--ease-out),
    transform var(--dur-base) var(--ease-out);
}

.update-banner-enter-from,
.update-banner-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

@media (prefers-reduced-motion: reduce) {
  .update-banner-enter-active,
  .update-banner-leave-active {
    transition: none;
  }
}
</style>
