<template>
  <SettingCard
    id="setting-apple-music"
    :title="t('settings.connectors.apple.title')"
    :description="t('settings.connectors.apple.description')"
  >
    <template #icon><Music2 :size="22" /></template>

    <p v-if="!appleStore.drmReady" class="hint" role="status">
      {{ t("settings.connectors.apple.drmUnavailable") }}
    </p>

    <!-- Signed in -->
    <div v-if="appleStore.signedIn" class="stack">
      <p class="hint strong">
        {{ t("settings.connectors.apple.connected", { storefront: (appleStore.storefront || "us").toUpperCase() }) }}
      </p>
      <p v-if="!appleStore.secureStorageAvailable" class="hint">
        {{ t("settings.connectors.apple.insecureStorageWarning") }}
      </p>
      <p class="hint">
        {{ t("settings.connectors.apple.engineNote") }}
      </p>
      <div class="actions">
        <BaseButton size="sm" variant="ghost" @click="appleStore.signOut()">
          {{ t("settings.connectors.apple.signOut") }}
        </BaseButton>
      </div>
    </div>

    <div v-else class="actions">
      <BaseButton variant="primary" :loading="appleStore.authStep === 'busy'" @click="appleStore.signIn()">
        {{ t("settings.connectors.apple.signIn") }}
      </BaseButton>
    </div>

    <p v-if="appleStore.error" class="hint error" role="alert">
      {{ appleStore.error }}
    </p>
  </SettingCard>
</template>

<script setup>
import { onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { Music2 } from "@lucide/vue"
import { useAppleStore } from "../../store/apple.js"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const appleStore = useAppleStore()

onMounted(() => appleStore.fetchStatus())
</script>

<style scoped>
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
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
</style>
