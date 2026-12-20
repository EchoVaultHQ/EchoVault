<template>
  <SettingCard
    id="setting-apple-music"
    :title="t('settings.connectors.apple.title')"
    :description="t('settings.connectors.apple.description')"
  >
    <template #icon><Music2 :size="22" /></template>

    <!-- Unsupported / WSL2 missing -->
    <div v-if="!appleStore.supported" class="stack">
      <p class="hint">
        {{
          appleStore.reason === "wsl2-missing" || appleStore.reason === "no-distro"
            ? t("settings.connectors.apple.wslMissing")
            : t("settings.connectors.apple.unsupported")
        }}
      </p>
      <div v-if="appleStore.reason === 'wsl2-missing' || appleStore.reason === 'no-distro'" class="actions">
        <code class="cmd">wsl --install -d Ubuntu</code>
        <BaseButton size="sm" variant="ghost" @click="copyWslCmd">
          {{ t("settings.connectors.apple.copyCommand") }}
        </BaseButton>
        <BaseButton size="sm" @click="appleStore.recheckEnv()">
          {{ t("settings.connectors.apple.recheck") }}
        </BaseButton>
      </div>
    </div>

    <!-- FairPlay runtime missing -->
    <div v-else-if="!appleStore.runtimeReady" class="stack">
      <p class="hint">{{ t("settings.connectors.apple.runtimeHint") }}</p>
      <p v-if="appleStore.mode === 'win-wsl2'" class="hint">
        {{ t("settings.connectors.apple.modeWsl2", { distro: appleStore.distro || "WSL2" }) }}
      </p>
      <div v-if="appleStore.installing" class="stack">
        <p class="hint strong">
          {{
            appleStore.setupProgress?.total
              ? t("settings.connectors.apple.installingProgress", {
                  done: appleStore.setupProgress.done,
                  total: appleStore.setupProgress.total,
                  file: appleStore.setupProgress.currentFile || "",
                })
              : t("settings.connectors.apple.installing")
          }}
        </p>
        <progress
          v-if="appleStore.setupProgress?.total"
          class="install-bar"
          :value="appleStore.setupProgress.done"
          :max="appleStore.setupProgress.total"
        />
        <div class="actions">
          <BaseButton size="sm" variant="ghost" @click="appleStore.cancelInstall()">
            {{ t("settings.connectors.apple.cancel") }}
          </BaseButton>
        </div>
      </div>
      <div v-else class="actions">
        <BaseButton variant="primary" @click="appleStore.installRuntime()">
          {{ t("settings.connectors.apple.downloadRuntime") }}
        </BaseButton>
        <BaseButton size="sm" variant="ghost" @click="appleStore.recheckEnv()">
          {{ t("settings.connectors.apple.recheck") }}
        </BaseButton>
      </div>
    </div>

    <!-- Signed in -->
    <div v-else-if="appleStore.signedIn" class="stack">
      <p class="hint strong">
        {{
          t("settings.connectors.apple.connected", {
            storefront: (appleStore.storefront || "us").toUpperCase(),
            mode: appleStore.mode === "win-wsl2" ? "WSL2" : "Linux",
          })
        }}
      </p>
      <p v-if="!appleStore.secureStorageAvailable" class="hint">
        {{ t("settings.connectors.apple.insecureStorageWarning") }}
      </p>
      <p class="hint">
        {{ t("settings.connectors.apple.engineNote") }}
      </p>
      <div class="row">
        <span id="apple-quality-label">{{ t("settings.connectors.apple.qualityLabel") }}</span>
        <select
          class="quality-select"
          :value="appleStore.quality"
          aria-labelledby="apple-quality-label"
          @change="appleStore.setQuality($event.target.value)"
        >
          <option value="hires">{{ t("settings.connectors.apple.qualityHires") }}</option>
          <option value="lossless">{{ t("settings.connectors.apple.qualityLossless") }}</option>
          <option value="aac">{{ t("settings.connectors.apple.qualityAac") }}</option>
        </select>
      </div>
      <div class="actions">
        <BaseButton size="sm" variant="ghost" @click="appleStore.signOut('account')">
          {{ t("settings.connectors.apple.signOut") }}
        </BaseButton>
        <BaseButton size="sm" variant="danger" @click="appleStore.signOut('device')">
          {{ t("settings.connectors.apple.forgetDevice") }}
        </BaseButton>
      </div>
    </div>

    <!-- 2FA verification step -->
    <form v-else-if="appleStore.authStep === 'needs_code'" class="stack" @submit.prevent="submitCode">
      <p class="hint strong">{{ t("settings.connectors.apple.twoFactorPrompt") }}</p>
      <input
        v-model="code"
        type="text"
        inputmode="numeric"
        class="text-input"
        autocomplete="one-time-code"
        maxlength="8"
        :aria-label="t('settings.connectors.apple.codePlaceholder')"
        :placeholder="t('settings.connectors.apple.codePlaceholder')"
      />
      <div class="actions">
        <BaseButton type="submit" variant="primary" :disabled="codeDigits.length < 6">
          {{ t("settings.connectors.apple.verify") }}
        </BaseButton>
        <BaseButton size="sm" variant="ghost" @click="appleStore.resendCode()">
          {{ t("settings.connectors.apple.resendCode") }}
        </BaseButton>
        <BaseButton size="sm" variant="ghost" @click="cancelSignIn">
          {{ t("settings.connectors.apple.cancel") }}
        </BaseButton>
      </div>
    </form>

    <!-- Sign-in form -->
    <form v-else class="stack" @submit.prevent="doSignIn">
      <p v-if="!appleStore.helperPresent" class="hint">
        {{ t("settings.connectors.apple.helperMissing") }}
      </p>
      <input
        v-model="appleId"
        type="email"
        class="text-input"
        autocomplete="username"
        :aria-label="t('settings.connectors.apple.appleIdPlaceholder')"
        :placeholder="t('settings.connectors.apple.appleIdPlaceholder')"
      />
      <input
        v-model="password"
        type="password"
        class="text-input"
        autocomplete="current-password"
        :aria-label="t('settings.connectors.apple.passwordPlaceholder')"
        :placeholder="t('settings.connectors.apple.passwordPlaceholder')"
      />
      <div class="actions">
        <BaseButton
          type="submit"
          variant="primary"
          :disabled="!appleId.trim() || !password || !appleStore.helperPresent"
          :loading="appleStore.authStep === 'busy'"
        >
          {{ t("settings.connectors.apple.signIn") }}
        </BaseButton>
      </div>
    </form>

    <p v-if="appleStore.error" class="hint error" role="alert">
      {{ appleStore.error }}
    </p>
  </SettingCard>
</template>

<script setup>
import { computed, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Music2 } from "@lucide/vue"
import { useAppleStore } from "../../store/apple.js"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const appleStore = useAppleStore()

const appleId = ref("")
const password = ref("")
const code = ref("")

const codeDigits = computed(() => code.value.replace(/\D/g, ""))

onMounted(() => appleStore.fetchStatus())

async function doSignIn() {
  const email = appleId.value.trim()
  const pass = password.value
  password.value = "" // Clear immediately from component state
  if (!email || !pass) return
  await appleStore.signIn(email, pass)
}

async function submitCode() {
  const digits = codeDigits.value
  if (digits.length < 6) return
  code.value = ""
  await appleStore.submitCode(digits)
}

async function cancelSignIn() {
  code.value = ""
  await appleStore.cancelSignIn()
}

function copyWslCmd() {
  navigator.clipboard?.writeText("wsl --install -d Ubuntu").catch(() => {})
}
</script>

<style scoped>
.install-bar {
  width: 100%;
  height: 6px;
  accent-color: var(--accent);
}
.install-bar::-webkit-progress-value {
  transition: width var(--dur-2, 200ms) var(--ease-out, ease-out);
}
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  font-size: var(--font-size-base);
  color: var(--text-primary);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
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
  margin-top: var(--space-2);
  color: var(--danger);
}

.text-input {
  display: block;
  width: 100%;
  max-width: 320px;
  padding: var(--space-3) var(--space-4);
  font-size: var(--font-size-sm);
}

.quality-select {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.cmd {
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-primary);
}
</style>
