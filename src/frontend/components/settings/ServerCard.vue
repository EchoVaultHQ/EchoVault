<template>
  <SettingCard
    :id="`setting-${type}`"
    :title="t(`settings.connectors.${type}.title`)"
    :description="t(`settings.connectors.${type}.description`)"
  >
    <div class="panel">
      <!-- the signature: EchoVault patched into the server, live once signed in -->
      <div class="patch" :class="linkState" aria-hidden="true">
        <span class="end"><img :src="appIcon" alt="" /></span>
        <span class="cable"></span>
        <span class="end"><BrandMark :type="type" :size="34" :on="linkState !== 'idle'" /></span>
      </div>

      <form v-if="showForm" class="stack" @submit.prevent="connect">
        <p v-if="server" class="hint strong">{{ t("settings.connectors.server.signInAgain") }}</p>

        <div class="field">
          <label :for="`${type}-url`">{{ t("settings.connectors.server.address") }}</label>
          <div class="input">
            <Globe :size="16" aria-hidden="true" />
            <input :id="`${type}-url`" v-model="url" type="text" inputmode="url" autocomplete="off" spellcheck="false" autocapitalize="off" :aria-describedby="`${type}-url-help`" :placeholder="t(`settings.connectors.${type}.addressExample`)" />
          </div>
          <p :id="`${type}-url-help`" class="hint">{{ t("settings.connectors.server.addressHelp") }}</p>
          <p v-if="unencrypted" class="hint warn">
            <TriangleAlert :size="14" aria-hidden="true" />{{ t("settings.connectors.server.unencrypted") }}
          </p>
        </div>

        <div class="field">
          <label :for="`${type}-user`">{{ t("settings.connectors.server.username") }}</label>
          <div class="input">
            <User :size="16" aria-hidden="true" />
            <input :id="`${type}-user`" v-model="username" type="text" autocomplete="off" spellcheck="false" autocapitalize="off" />
          </div>
        </div>

        <div class="field">
          <label :for="`${type}-password`">{{ t("settings.connectors.server.password") }}</label>
          <div class="input">
            <Lock :size="16" aria-hidden="true" />
            <input :id="`${type}-password`" v-model="password" :type="reveal ? 'text' : 'password'" autocomplete="off" spellcheck="false" autocapitalize="off" />
            <button type="button" class="reveal" :aria-label="t(`settings.connectors.server.${reveal ? 'hidePassword' : 'showPassword'}`)" :aria-pressed="reveal" @click="reveal = !reveal">
              <component :is="reveal ? EyeOff : Eye" :size="16" aria-hidden="true" />
            </button>
          </div>
        </div>

        <p v-if="error" class="hint error" role="alert">{{ errorText }}</p>
        <BaseButton class="submit" type="submit" variant="primary" size="lg" :disabled="!canConnect" :loading="busy">
          {{ t(`settings.connectors.server.${busy ? 'connecting' : 'connect'}`) }}
        </BaseButton>
        <BaseButton v-if="editing" variant="ghost" size="sm" @click="editing = false">{{ t("common.cancel") }}</BaseButton>
        <p class="hint centre">{{ t("settings.connectors.server.privacy") }}</p>
      </form>

      <div v-else class="stack">
        <p class="hint strong centre">{{ t("settings.connectors.server.connected", { name: server.name, username: server.username }) }}</p>
        <p class="hint centre mono">{{ server.url }}</p>
        <p class="hint centre">{{ t("settings.connectors.server.songs", { count: server.songCount }) }} · {{ lastSync }}</p>
        <p v-if="server.status === 'syncing'" class="hint centre" role="status">{{ t("settings.connectors.server.syncing", { count: server.progress }) }}</p>
        <p v-if="error" class="hint error centre" role="alert">{{ errorText }}</p>
      </div>

      <template v-if="server && !editing">
        <div v-if="impact" class="actions" role="alert">
          <span class="hint strong">{{ t("settings.connectors.server.confirmDisconnect", impact) }}</span>
          <BaseButton size="sm" variant="danger" @click="disconnect">{{ t("settings.connectors.server.disconnectYes") }}</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="impact = null">{{ t("settings.connectors.server.disconnectNo") }}</BaseButton>
        </div>
        <div v-else class="actions">
          <BaseButton v-if="server.status !== 'signed-out'" size="sm" :loading="server.status === 'syncing'" @click="store.sync(server.id)">{{ t("settings.connectors.server.syncNow") }}</BaseButton>
          <BaseButton v-if="server.status !== 'signed-out'" size="sm" variant="ghost" @click="edit">{{ t("settings.connectors.server.edit") }}</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="askDisconnect">{{ t("settings.connectors.server.disconnect") }}</BaseButton>
        </div>
      </template>
    </div>
  </SettingCard>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useSourcesStore } from "../../store/sources.js"
import { Eye, EyeOff, Globe, Lock, TriangleAlert, User } from "@lucide/vue"
import appIcon from "../../assets/icons/app-icon.png"
import SettingCard from "../ui/SettingCard.vue"
import BrandMark from "../ui/BrandMark.vue"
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
const reveal = ref(false)
const editing = ref(false)
const showForm = computed(() => !server.value || server.value.status === "signed-out" || editing.value)

function edit() {
  url.value = server.value.url || ""
  username.value = server.value.username || ""
  password.value = ""
  failed.value = null
  editing.value = true
}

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
const errorText = computed(() =>
  t(`settings.connectors.server.errors.${error.value}`, { type: t(`settings.connectors.${props.type}.title`) }),
)
const linkState = computed(() => {
  if (busy.value || server.value?.status === "syncing") return "busy"
  return server.value && server.value.status === "ok" ? "live" : "idle"
})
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
    if (result.ok) {
      password.value = ""
      reveal.value = false
      editing.value = false
    }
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
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  max-width: 440px;
  padding: var(--space-5);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl);
}

.patch {
  display: flex;
  align-items: center;
}

.end {
  display: grid;
  place-items: center;
  flex: none;
  width: 64px;
  height: 64px;
  background: var(--surface-0);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
}

.end img:not(.brand-mark) {
  width: 56px;
  height: 56px;
}

.cable {
  position: relative;
  flex: 1;
  height: 2px;
  overflow: hidden;
  background: var(--border-strong);
}

.live .cable {
  background: var(--accent);
}

/* a signal travelling down the cable while something is in flight */
.busy .cable::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  animation: travel 1.1s linear infinite;
}

@keyframes travel {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .busy .cable::after { animation: none; }
}
:root[data-motion="reduced"] .busy .cable::after { animation: none; }

.stack,
.field {
  display: flex;
  flex-direction: column;
}

.stack {
  gap: var(--space-4);
}

.field {
  gap: var(--space-2);
}

label {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.input {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  height: 44px;
  padding: 0 var(--space-3);
  background: var(--surface-0);
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-tertiary);
}

.input:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.input input {
  flex: 1;
  min-width: 0;
  height: 100%;
  background: none;
  border: 0;
  outline: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}

.input input::placeholder {
  color: var(--text-tertiary);
}

.reveal {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  background: none;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  cursor: pointer;
}

.reveal:hover {
  color: var(--text-primary);
}

.submit {
  width: 100%;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: var(--space-3);
}

.hint {
  margin: 0;
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.hint.strong {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.hint.centre {
  text-align: center;
}

.hint.mono {
  font-family: var(--font-mono);
}

.hint.warn {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  color: var(--text-primary);
}

.hint.warn svg {
  flex: none;
  margin-top: 2px;
  color: var(--danger);
}

.hint.error {
  color: var(--danger);
}
</style>
