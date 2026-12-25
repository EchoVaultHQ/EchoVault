<template>
  <SettingCard
    :id="`setting-${type}`"
    :title="t(`settings.connectors.${type}.title`)"
    :description="t(`settings.connectors.${type}.description`)"
  >
    <form v-if="!server || server.status === 'signed-out'" class="stack" @submit.prevent="connect">
      <p v-if="server" class="hint strong">{{ t("settings.connectors.server.signInAgain") }}</p>
      <input v-model="url" type="text" class="text-input" autocomplete="off" :aria-label="t('settings.connectors.server.address')" :placeholder="t('settings.connectors.server.address')" />
      <input v-model="username" type="text" class="text-input" autocomplete="off" :aria-label="t('settings.connectors.server.username')" :placeholder="t('settings.connectors.server.username')" />
      <input v-model="password" type="password" class="text-input" autocomplete="off" :aria-label="t('settings.connectors.server.password')" :placeholder="t('settings.connectors.server.password')" />
      <p v-if="unencrypted" class="hint">{{ t("settings.connectors.server.unencrypted") }}</p>
      <div class="actions">
        <BaseButton type="submit" variant="primary" :disabled="!canConnect" :loading="busy">
          {{ t("settings.connectors.server.connect") }}
        </BaseButton>
      </div>
    </form>

    <div v-else class="stack">
      <p class="hint strong">{{ t("settings.connectors.server.connected", { name: server.name, username: server.username }) }}</p>
      <p class="hint">{{ t("settings.connectors.server.songs", { count: server.songCount }) }} · {{ lastSync }}</p>
      <p v-if="server.status === 'syncing'" class="hint" role="status">{{ t("settings.connectors.server.syncing", { count: server.progress }) }}</p>
    </div>

    <template v-if="server">
      <div v-if="impact" class="actions below" role="alert">
        <span class="hint strong">{{ t("settings.connectors.server.confirmDisconnect", impact) }}</span>
        <BaseButton size="sm" variant="danger" @click="disconnect">{{ t("settings.connectors.server.disconnectYes") }}</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="impact = null">{{ t("settings.connectors.server.disconnectNo") }}</BaseButton>
      </div>
      <div v-else class="actions below">
        <BaseButton v-if="server.status !== 'signed-out'" size="sm" :loading="server.status === 'syncing'" @click="store.sync(server.id)">{{ t("settings.connectors.server.syncNow") }}</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="askDisconnect">{{ t("settings.connectors.server.disconnect") }}</BaseButton>
      </div>
    </template>

    <p v-if="error" class="hint error" role="alert">
      {{ t(`settings.connectors.server.errors.${error}`, { type: t(`settings.connectors.${type}.title`) }) }}
    </p>
  </SettingCard>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useSourcesStore } from "../../store/sources.js"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const props = defineProps({ type: { type: String, required: true } })
const { t } = useI18n()
const store = useSourcesStore()

const server = computed(() => store.servers.find((s) => s.type === props.type))
const url = ref("")
const username = ref("")
const password = ref("")
const busy = ref(false)
const failed = ref(null)
const impact = ref(null)

onMounted(() => store.load())
// Signing in again starts from the address and name already known.
watch(
  server,
  (s) => {
    if (!s) return
    url.value ||= s.url || ""
    username.value ||= s.username || ""
  },
  { immediate: true },
)

const unencrypted = computed(() => url.value.trim() !== "" && !/^https:/i.test(url.value.trim()))
const canConnect = computed(() => url.value.trim() !== "" && username.value.trim() !== "" && password.value !== "")
const error = computed(() => failed.value || (server.value?.status === "signed-out" ? null : server.value?.error))
const lastSync = computed(() => {
  const at = server.value?.lastSyncedAt
  // SQLite's datetime('now') is UTC without a zone.
  return at
    ? t("settings.connectors.server.lastSync", { when: new Date(`${at.replace(" ", "T")}Z`).toLocaleString() })
    : t("settings.connectors.server.neverSynced")
})

async function connect() {
  if (!canConnect.value || busy.value) return
  busy.value = true
  failed.value = null
  try {
    const input = { type: props.type, url: url.value.trim(), username: username.value.trim(), password: password.value }
    if (server.value) input.id = server.value.id
    const result = await store.connect(input)
    if (result.ok) password.value = ""
    else failed.value = result.error
  } finally {
    busy.value = false
  }
}

async function askDisconnect() {
  impact.value = await window.api.servers.impact(server.value.id)
}

async function disconnect() {
  const id = server.value.id
  impact.value = null
  url.value = ""
  username.value = ""
  await store.disconnect(id)
}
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

.below {
  margin-top: var(--space-3);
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

.text-input {
  display: block;
  width: 100%;
  max-width: 320px;
  padding: var(--space-3) var(--space-4);
  font-size: var(--font-size-sm);
}
</style>
