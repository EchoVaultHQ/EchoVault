<template>
  <SettingsSection :title="t('settings.about.title')" :description="t('settings.about.description')">
    <div class="identity">
      <img src="../../assets/icons/app-icon.png" :alt="t('settings.about.iconAlt')" class="app-icon" />
      <div>
        <h3>{{ t("app.name") }}</h3>
        <p>{{ t("settings.about.appDescription") }}</p>
      </div>
    </div>

    <SettingCard id="setting-updates" :title="t('settings.about.updates')">
      <div class="update">
        <div>
          <p class="version">{{ t("settings.about.version", { version }) }}</p>
          <div class="update-status" role="status">
            <p v-if="updateStore.available" class="update-status-line">
              {{ t("update.available", { version: updateStore.version }) }}
              <a :href="updateStore.url" @click.prevent="openLink(updateStore.url)">{{ t("update.download") }}</a>
            </p>
            <p v-else-if="updateStore.failed" class="update-status-line error">{{ t("settings.about.updateFailed") }}</p>
            <p v-else-if="updateStore.checked" class="update-status-line">{{ t("settings.about.upToDate") }}</p>
          </div>
        </div>
        <BaseButton size="sm" :loading="checkingForUpdates" @click="checkForUpdatesNow">
          <RefreshCw :size="14" aria-hidden="true" />
          {{ checkingForUpdates ? t("settings.about.checking") : t("settings.about.checkForUpdates") }}
        </BaseButton>
      </div>
    </SettingCard>

    <SettingCard id="setting-project" :title="t('settings.about.project')">
      <button type="button" class="link-row" @click="openLog">
        <span>{{ t("settings.about.openLog") }}</span>
        <ExternalLink :size="16" aria-hidden="true" />
      </button>
      <button type="button" class="link-row" @click="openLink(`${REPO}/blob/main/LICENSE`)">
        <span>{{ t("settings.about.license") }}</span>
        <span class="aside">GPL-3.0-or-later</span>
        <ExternalLink :size="16" aria-hidden="true" />
      </button>
      <button type="button" class="link-row" @click="openLink(ROADMAP)">
        <span>{{ t("settings.about.roadmap") }}</span>
        <ExternalLink :size="16" aria-hidden="true" />
      </button>
      <button type="button" class="link-row" @click="openLink(REPO)">
        <span>{{ t("settings.about.source") }}</span>
        <ExternalLink :size="16" aria-hidden="true" />
      </button>
    </SettingCard>

    <SettingCard id="setting-diagnostics" :title="t('settings.about.diagnostics.title')">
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

    <SettingCard id="setting-credits" :title="t('settings.about.builtBy')">
      <ul class="people">
        <li v-for="person in PEOPLE" :key="person.login">
          <button type="button" class="person" @click="openLink(`https://github.com/${person.login}`)">
            <img :src="person.avatar" alt="" />
            <span>{{ person.login }}</span>
          </button>
        </li>
      </ul>
    </SettingCard>

    <footer class="legal">
      <p>{{ t("settings.about.legal") }}</p>
      <p>
        <i18n-t keypath="settings.about.attribution" tag="span">
          <template #author><a href="https://www.flaticon.com/authors/iyahicon" target="_blank" rel="noopener noreferrer">IYAHICON</a></template>
          <template #source><a href="https://www.flaticon.com/free-icons/echo-dot" target="_blank" rel="noopener noreferrer">Flaticon</a></template>
        </i18n-t>
      </p>
    </footer>
  </SettingsSection>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue"
import { useI18n } from "vue-i18n"
import { Copy, ExternalLink, RefreshCw } from "@lucide/vue"
import { useUpdateStore } from "../../store/update.js"
import { usePlayerStore } from "../../store/player.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"
import ankush from "../../assets/contributors/ACS-lessgo.png"
import rohan from "../../assets/contributors/rohan-prasen.jpg"

const REPO = "https://github.com/EchoVaultHQ/EchoVault"
const ROADMAP = "https://echovaulthq.github.io/EchoVault/roadmap/"
// bundled, so opening this page makes no network request
const PEOPLE = [
  { login: "ACS-lessgo", avatar: ankush },
  { login: "rohan-prasen", avatar: rohan },
]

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

async function openLink(url) {
  const result = await window.api.openExternal(url)
  if (!result?.success) {
    window.api.showToast?.(t("settings.about.openLinkFailed"), "error")
  }
}

async function openLog() {
  const result = await window.api.openLog()
  if (!result?.success) {
    window.api.showToast?.(t("settings.about.openLogFailed"), "error")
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
.identity {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4) 0;
}

.app-icon {
  width: 72px;
  height: 72px;
  border-radius: var(--radius-xl);
}

.identity h3 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-2xl);
  color: var(--text-primary);
}

.identity p {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.update {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.version {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.update-status-line {
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.update-status-line.error {
  color: var(--danger);
}

.update-status-line a {
  margin-left: var(--space-2);
  color: var(--accent);
}

.link-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 40px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.link-row > :first-child {
  flex: 1;
}

.link-row .aside {
  color: var(--text-secondary);
}

.link-row svg {
  flex: none;
  color: var(--text-secondary);
}

.link-row:hover svg {
  color: var(--text-primary);
}

.link-row:focus-visible,
.person:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.facts {
  display: grid;
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
}

.facts div {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  font-size: var(--font-size-sm);
}

.facts dt {
  color: var(--text-secondary);
}

.facts dd {
  margin: 0;
  min-width: 0;
  font-family: var(--font-mono);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.people {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-5);
  margin: 0;
  padding: 0;
  list-style: none;
}

.person {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
}

.person img {
  width: 48px;
  height: 48px;
  border-radius: 50%;
}

.legal {
  padding: var(--space-4) 0 0;
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-xs);
  line-height: 1.6;
  color: var(--text-tertiary);
}

.legal p {
  margin: 0 0 var(--space-2);
}

.legal a {
  color: var(--text-secondary);
}
</style>
