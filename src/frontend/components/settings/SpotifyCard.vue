<template>
  <SettingCard id="setting-spotify" title="Spotify" :description="t('spotify.hint')">
    <p v-if="busy" class="hint" role="status">{{ t("spotify.signingIn") }}</p>
    <BaseButton v-else-if="signedIn" size="sm" variant="ghost" @click="signOut">{{ t("spotify.signOut") }}</BaseButton>
    <BaseButton v-else variant="primary" @click="signIn">{{ t("spotify.signIn") }}</BaseButton>
    <p v-if="error" class="hint error" role="alert">{{ t(`spotify.${error}`) }}</p>
  </SettingCard>
</template>

<script setup>
import { onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const signedIn = ref(false)
const busy = ref(false)
const error = ref("")

async function signIn() {
  busy.value = true
  error.value = ""
  const reply = await window.api.spotify.call("signIn")
  busy.value = false
  signedIn.value = reply.ok
  if (!reply.ok) error.value = reply.error === "premium" ? "premium" : "failed"
}

async function signOut() {
  await window.api.spotify.signOut()
  signedIn.value = false
}

onMounted(async () => {
  const reply = await window.api.spotify.call("status")
  signedIn.value = Boolean(reply.data?.signedIn)
})
</script>

<style scoped>
.hint {
  margin: var(--space-2) 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.hint.error {
  color: var(--danger);
}
</style>
