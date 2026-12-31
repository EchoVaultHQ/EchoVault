<template>
  <SettingCard
    id="setting-youtube"
    :title="t('youtube.title')"
    :description="t('settings.connectors.youtube.description')"
  >
    <div class="stack">
      <p v-if="signedIn && name" class="hint strong">{{ t("settings.connectors.youtube.signedInAs", { name }) }}</p>
      <p class="hint">{{ t(signedIn ? "settings.connectors.youtube.signedIn" : "settings.connectors.youtube.guest") }}</p>
      <p v-if="signingIn" class="hint" role="status">{{ t("youtube.signingIn") }}</p>
      <div class="actions">
        <BaseButton v-if="signedIn" size="sm" variant="ghost" @click="signOut">{{ t("youtube.signOut") }}</BaseButton>
        <BaseButton v-else variant="primary" :loading="signingIn" @click="signIn">{{ t("youtube.signIn") }}</BaseButton>
      </div>
      <p v-if="error" class="hint error" role="alert">{{ t(`youtube.signInError.${error}`) }}</p>
    </div>
  </SettingCard>
</template>

<script setup>
import { onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useYouTubeAccount } from "../../utils/useYouTubeAccount.js"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const { name, signedIn, signingIn, error, refresh, signIn, signOut } = useYouTubeAccount()

onMounted(refresh)
</script>

<style scoped>
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.actions {
  display: flex;
}

.hint {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.hint.strong {
  color: var(--text-primary);
}

.hint.error {
  color: var(--danger);
}
</style>
