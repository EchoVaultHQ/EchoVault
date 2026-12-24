<template>
  <SettingsSection :title="t('settings.connectors.title')" :description="t('settings.connectors.description')">
    <SettingCard
      id="setting-lyrics"
      :title="t('settings.connectors.lyrics.title')"
      :description="t('settings.connectors.lyrics.description')"
    >
      <template #icon><Cloud :size="22" /></template>
      <div class="row">
        <span id="lyrics-label">{{ t("settings.connectors.lyrics.toggle") }}</span>
        <ToggleSwitch labelledby="lyrics-label" :modelValue="fetchLyricsOnline" @update:modelValue="toggleLyrics" />
      </div>
    </SettingCard>

    <SettingCard
      id="setting-motion-art"
      :title="t('settings.connectors.motionArt.title')"
      :description="t('settings.connectors.motionArt.description')"
    >
      <template #icon><Film :size="22" /></template>
      <div class="row">
        <span id="motion-art-label">{{ t("settings.connectors.motionArt.toggle") }}</span>
        <ToggleSwitch labelledby="motion-art-label" :modelValue="motionArt" @update:modelValue="toggleMotionArt" />
      </div>
    </SettingCard>

    <SettingCard
      id="setting-lastfm"
      :title="t('settings.connectors.lastfm.title')"
      :description="t('settings.connectors.lastfm.description')"
    >
      <template #icon><img :src="Fm" class="icon" alt="" /></template>

      <ol class="steps" :aria-label="t('settings.connectors.lastfm.stepsLabel')">
        <li
          v-for="(label, i) in stepLabels"
          :key="i"
          class="step"
          :class="{ done: i < step, current: i === step }"
          :aria-current="i === step ? 'step' : undefined"
        >
          <span class="step-dot" aria-hidden="true"><Check v-if="i < step" :size="12" /><template v-else>{{ i + 1 }}</template></span>
          {{ label }}
        </li>
      </ol>

      <form v-if="step === 0" class="stack" @submit.prevent="saveKeys">
        <p class="hint">
          {{ t("settings.connectors.lastfm.credentialsHint") }}
          <a href="https://www.last.fm/api/account/create" target="_blank" rel="noopener noreferrer">last.fm/api/account/create</a>
        </p>
        <input
          v-model="lastfmApiKey"
          type="text"
          class="text-input"
          autocomplete="off"
          :aria-label="t('settings.connectors.lastfm.apiKeyLabel')"
          :placeholder="t('settings.connectors.lastfm.apiKeyLabel')"
        />
        <input
          v-model="lastfmApiSecret"
          type="password"
          class="text-input"
          autocomplete="off"
          :aria-label="t('settings.connectors.lastfm.apiSecretLabel')"
          :placeholder="t('settings.connectors.lastfm.apiSecretLabel')"
        />
        <div class="actions">
          <BaseButton type="submit" variant="primary" :disabled="!canSave" :loading="busy">
            {{ busy ? t("settings.connectors.lastfm.saving") : t("settings.connectors.lastfm.saveKeys") }}
          </BaseButton>
          <span class="hint">{{ t("settings.connectors.lastfm.keysStored") }}</span>
        </div>
      </form>

      <div v-else-if="step === 1" class="stack">
        <div class="actions">
          <BaseButton variant="primary" :loading="busy" @click="connect">
            {{ busy ? t("settings.connectors.lastfm.connecting") : t("settings.connectors.lastfm.connect") }}
          </BaseButton>
        </div>
      </div>

      <div v-else-if="step === 2" class="stack">
        <p class="hint">{{ t("settings.connectors.lastfm.authorizeHint") }}</p>
        <div class="actions">
          <BaseButton variant="primary" :loading="busy" @click="confirmAuth">
            {{ busy ? t("settings.connectors.lastfm.confirming") : t("settings.connectors.lastfm.confirm") }}
          </BaseButton>
        </div>
      </div>

      <div v-else class="stack">
        <p class="hint strong">{{ t("settings.connectors.lastfm.connectedAs", { username: lastfmStore.username }) }}</p>
        <div class="row">
          <span id="scrobble-label">{{ t("settings.connectors.lastfm.scrobbling") }}</span>
          <ToggleSwitch labelledby="scrobble-label" :modelValue="lastfmStore.scrobblingEnabled" @update:modelValue="lastfmStore.toggleEnabled" />
        </div>
        <div v-if="confirmingDisconnect" class="actions" role="alert">
          <span class="hint strong">{{ t("settings.connectors.lastfm.confirmDisconnect") }}</span>
          <BaseButton size="sm" variant="danger" @click="disconnect">{{ t("settings.connectors.lastfm.disconnectYes") }}</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="confirmingDisconnect = false">{{ t("settings.connectors.lastfm.disconnectNo") }}</BaseButton>
        </div>
        <div v-else class="actions">
          <BaseButton size="sm" variant="ghost" @click="confirmingDisconnect = true">
            {{ t("settings.connectors.lastfm.disconnect") }}
          </BaseButton>
        </div>
      </div>

      <p v-if="lastfmStore.error" class="hint error" role="alert">
        {{ t("settings.connectors.lastfm.error", { error: lastfmStore.error }) }}
      </p>
    </SettingCard>
  <AppleMusicCard />
  <CliCard />
  </SettingsSection>
</template>

<script setup>
import { computed, ref, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { Cloud, Check, Film } from "@lucide/vue"
import { Fm } from "../../assets/icons/icons.js"
import { useLastfmStore } from "../../store/lastfm.js"
import { isOnlineLyricsEnabled, setOnlineLyricsEnabled } from "../../utils/lyricsOnline.js"
import { isMotionArtEnabled, setMotionArtEnabled } from "../../utils/motionArtPref.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import BaseButton from "../ui/BaseButton.vue"
import CliCard from "./CliCard.vue"
import AppleMusicCard from "./AppleMusicCard.vue"

const { t } = useI18n()
const lastfmStore = useLastfmStore()
const lastfmApiKey = ref("")
const lastfmApiSecret = ref("")
const busy = ref(false)
const confirmingDisconnect = ref(false)

onMounted(() => lastfmStore.fetchStatus())

const stepLabels = computed(() => ["keys", "connect", "authorize", "done"].map((k) => t(`settings.connectors.lastfm.steps.${k}`)))

// 0 keys -> 1 connect -> 2 authorize in the browser -> 3 connected
const step = computed(() => {
  if (lastfmStore.connected) return 3
  if (lastfmStore.authPending) return 2
  if (lastfmStore.hasCredentials) return 1
  return 0
})

const canSave = computed(() => lastfmApiKey.value.trim() !== "" && lastfmApiSecret.value.trim() !== "")

// Every store action is wrapped so the button shows a pending state and can't fire twice.
async function guarded(fn) {
  if (busy.value) return
  busy.value = true
  try {
    await fn()
  } finally {
    busy.value = false
  }
}

const saveKeys = () => canSave.value && guarded(() => lastfmStore.saveCredentials(lastfmApiKey.value.trim(), lastfmApiSecret.value.trim()))
const connect = () => guarded(() => lastfmStore.connect())
const confirmAuth = () => guarded(() => lastfmStore.confirmAuth())

async function disconnect() {
  confirmingDisconnect.value = false
  await lastfmStore.disconnect()
}

const fetchLyricsOnline = ref(isOnlineLyricsEnabled())
function toggleLyrics(val) {
  fetchLyricsOnline.value = val
  setOnlineLyricsEnabled(val)
}

const motionArt = ref(isMotionArtEnabled())
function toggleMotionArt(val) {
  motionArt.value = val
  setMotionArtEnabled(val)
}
</script>

<style scoped>
.icon {
  width: 22px;
  height: 22px;
  margin-top: var(--space-1);
}

:root[data-scheme="dark"] .icon {
  filter: invert(100%) brightness(200%);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  font-size: var(--font-size-base);
  color: var(--text-primary);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.hint {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.hint.strong {
  color: var(--text-primary);
}

.hint.error {
  margin-top: var(--space-3);
  color: var(--danger);
}

.hint a {
  color: var(--accent);
}

.text-input {
  display: block;
  width: 100%;
  max-width: 320px;
  padding: var(--space-3) var(--space-4);
  font-size: var(--font-size-sm);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  margin: 0 0 var(--space-4);
  padding: 0;
  list-style: none;
}

.step {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.step.current {
  color: var(--text-primary);
  font-weight: 600;
}

.step.done {
  color: var(--text-secondary);
}

.step-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.step.current .step-dot {
  background: var(--accent);
  color: var(--accent-contrast);
  box-shadow: none;
}

.step.done .step-dot {
  background: var(--surface-3);
}
</style>
