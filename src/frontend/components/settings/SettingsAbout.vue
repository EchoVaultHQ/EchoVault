<template>
  <SettingsSection :title="t('settings.about.title')" :description="t('settings.about.description')">
    <div class="about-card">
      <img src="../../assets/icons/app-icon.png" :alt="t('settings.about.iconAlt')" class="app-icon" />
      <h3>{{ t("app.name") }}</h3>
      <p class="version">{{ t("settings.about.version", { version }) }}</p>
      <p class="description">{{ t("settings.about.appDescription") }}</p>

      <div class="update-status" role="status">
        <p v-if="updateStore.available" class="update-status-line">
          {{ t("update.available", { version: updateStore.version }) }}
          <a :href="updateStore.url" @click.prevent="openUpdateLink">{{ t("update.download") }}</a>
        </p>
        <p v-else-if="updateStore.failed" class="update-status-line error">{{ t("settings.about.updateFailed") }}</p>
        <p v-else-if="updateStore.checked" class="update-status-line">{{ t("settings.about.upToDate") }}</p>
      </div>
      <BaseButton :loading="checkingForUpdates" @click="checkForUpdatesNow">
        {{ checkingForUpdates ? t("settings.about.checking") : t("settings.about.checkForUpdates") }}
      </BaseButton>

      <p class="attribution">
        <i18n-t keypath="settings.about.attribution" tag="span">
          <template #author><a href="https://www.flaticon.com/authors/iyahicon" target="_blank" rel="noopener noreferrer">IYAHICON</a></template>
          <template #source><a href="https://www.flaticon.com/free-icons/echo-dot" target="_blank" rel="noopener noreferrer">Flaticon</a></template>
        </i18n-t>
      </p>
    </div>

    <SettingCard id="setting-diagnostics" :title="t('settings.about.diagnostics.title')">
      <template #icon><Stethoscope :size="22" /></template>
      <dl class="facts">
        <div>
          <dt>{{ t("settings.about.diagnostics.engine") }}</dt>
          <dd>{{ engineLabel }}</dd>
        </div>
        <div>
          <dt>{{ t("settings.about.diagnostics.platform") }}</dt>
          <dd>{{ platform }}</dd>
        </div>
      </dl>
      <BaseButton size="sm" variant="ghost" @click="copyDiagnostics">
        <Copy :size="14" aria-hidden="true" />
        {{ copyState === "copied" ? t("settings.about.diagnostics.copied") : t("settings.about.diagnostics.copy") }}
      </BaseButton>
      <p v-if="copyState === 'failed'" class="update-status-line error" role="alert">
        {{ t("settings.about.diagnostics.copyFailed") }}
      </p>
    </SettingCard>
  </SettingsSection>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue"
import { useI18n } from "vue-i18n"
import { Copy, Stethoscope } from "@lucide/vue"
import { useUpdateStore } from "../../store/update.js"
import { usePlayerStore } from "../../store/player.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const updateStore = useUpdateStore()
const player = usePlayerStore()
const version = ref("")
const checkingForUpdates = ref(false)
const copyState = ref("idle") // idle | copied | failed
let copyTimer = null

async function checkForUpdatesNow() {
  checkingForUpdates.value = true
  try {
    await updateStore.checkNow()
  } catch {
    updateStore.setResult({ available: false, failed: true })
  } finally {
    checkingForUpdates.value = false
  }
}

async function openUpdateLink() {
  const result = await window.api.openExternal(updateStore.url)
  if (!result?.success) {
    window.api.showToast?.(t("settings.about.openLinkFailed"), "error")
  }
}

const engineLabel = computed(() =>
  player.playbackEngine === "native"
    ? `echovault-engine${player.engineInfo?.version ? ` ${player.engineInfo.version}` : ""}`
    : t("settings.about.diagnostics.standardEngine"),
)
const platform = computed(() => window.api.platform || navigator.platform || "")

async function copyDiagnostics() {
  const text = [
    `EchoVault ${version.value}`,
    `${t("settings.about.diagnostics.engine")}: ${engineLabel.value}`,
    `${t("settings.about.diagnostics.platform")}: ${platform.value}`,
  ].join("\n")
  try {
    await navigator.clipboard.writeText(text)
    copyState.value = "copied"
  } catch {
    copyState.value = "failed"
  }
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => (copyState.value = "idle"), 2500)
}

onMounted(() => {
  Promise.resolve(window.api.getAppVersion?.()).then((v) => (version.value = v || "")).catch(() => {})
})
onBeforeUnmount(() => clearTimeout(copyTimer))
</script>

<style scoped>
.about-card {
  background: var(--surface-1);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-raised);
  padding: var(--space-6);
  margin-bottom: var(--space-3);
  text-align: center;
}

.app-icon {
  width: 80px;
  height: 80px;
  margin: 0 auto var(--space-3);
  border-radius: var(--radius-xl);
}

.about-card h3 {
  margin: 0 0 var(--space-1);
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-2xl);
  color: var(--text-primary);
}

.version {
  margin: 0 0 var(--space-3);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.description {
  margin: 0 0 var(--space-5);
  font-size: var(--font-size-base);
  color: var(--text-primary);
  line-height: 1.6;
}

.update-status {
  min-height: 1.5em;
  margin: 0 0 var(--space-3);
}

.update-status-line {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.update-status-line.error {
  color: var(--danger);
}

.update-status-line a {
  margin-left: var(--space-2);
  color: var(--accent);
}

.attribution {
  margin: var(--space-5) 0 0;
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.attribution a {
  color: var(--text-secondary);
}

.facts {
  display: grid;
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
}

.facts div {
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr);
  gap: var(--space-3);
}

.facts dt {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.facts dd {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
</style>
