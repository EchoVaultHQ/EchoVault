<template>
  <SettingCard
    id="setting-cli"
    :title="t('settings.connectors.cli.title')"
    :description="t('settings.connectors.cli.description')"
  >
    <template #icon><Terminal :size="22" /></template>

    <p class="requires">
      <span class="tag">{{ t("settings.connectors.cli.requiresTag") }}</span>
      {{ t("settings.connectors.cli.requires") }}
    </p>

    <p v-if="phase === 'checking'" class="hint" role="status">{{ t("settings.connectors.cli.checking") }}</p>

    <div v-else class="stack">
      <div v-if="status.installed && phase !== 'installing'" class="state">
        <span class="dot" aria-hidden="true" />
        <span class="strong">{{ t("settings.connectors.cli.installed", { version: status.version }) }}</span>
      </div>

      <div class="well">
        <code class="cmd"><span class="prompt" aria-hidden="true">$</span>{{ runCommand }}</code>
        <button type="button" class="copy" :aria-label="t('settings.connectors.cli.copy')" @click="copy(runCommand)">
          <Check v-if="copied === runCommand" :size="14" aria-hidden="true" />
          <Copy v-else :size="14" aria-hidden="true" />
        </button>
      </div>

      <div v-if="noPython" class="stack">
        <p class="hint" role="status">{{ t("settings.connectors.cli.noPython") }}</p>
        <div class="well">
          <code class="cmd"><span class="prompt" aria-hidden="true">$</span>{{ status.manual }}</code>
          <button type="button" class="copy" :aria-label="t('settings.connectors.cli.copy')" @click="copy(status.manual)">
            <Check v-if="copied === status.manual" :size="14" aria-hidden="true" />
            <Copy v-else :size="14" aria-hidden="true" />
          </button>
        </div>
        <div class="actions">
          <BaseButton size="sm" variant="ghost" @click="refresh">{{ t("settings.connectors.cli.recheck") }}</BaseButton>
        </div>
      </div>

      <template v-else>
        <div class="actions">
          <BaseButton variant="primary" :loading="phase === 'installing'" @click="install">
            {{ buttonLabel }}
          </BaseButton>
          <span v-if="phase !== 'installing'" class="hint">
            {{ t(status.installer === "pipx" ? "settings.connectors.cli.viaPipx" : "settings.connectors.cli.viaPip") }}
          </span>
        </div>
        <p v-if="phase === 'installing'" class="log" role="status" aria-live="polite">{{ lastLine || t("settings.connectors.cli.installing") }}</p>
        <p v-else-if="phase === 'done'" class="hint strong" role="status">{{ t("settings.connectors.cli.done") }}</p>
        <p v-else-if="phase === 'failed'" class="hint error" role="alert">
          {{ t("settings.connectors.cli.failed", { error }) }}
        </p>
      </template>
    </div>
  </SettingCard>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Terminal, Copy, Check } from "@lucide/vue"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const runCommand = "echovault"

const phase = ref("checking") // checking | idle | installing | done | failed
const status = ref({ installer: null, installed: false, version: null, manual: "pip install EchoVault-CLI" })
const lastLine = ref("")
const error = ref("")
const copied = ref("")
let copyTimer
let offLog = () => {}

const noPython = computed(() => status.value.installer === null)
const buttonLabel = computed(() => {
  if (phase.value === "installing") return t("settings.connectors.cli.installingShort")
  return t(status.value.installed ? "settings.connectors.cli.update" : "settings.connectors.cli.install")
})

async function refresh() {
  phase.value = "checking"
  try {
    status.value = { ...status.value, ...(await window.api.cli.status()) }
  } catch {
    status.value = { ...status.value, installer: null }
  }
  phase.value = "idle"
}

async function install() {
  if (phase.value === "installing") return
  phase.value = "installing"
  lastLine.value = ""
  error.value = ""
  const res = await window.api.cli.install()
  if (res?.ok) {
    await refresh()
    phase.value = "done"
  } else if (res?.code === "no_python") {
    await refresh()
  } else {
    error.value = res?.message ?? ""
    phase.value = "failed"
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = text
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copied.value = ""), 1500)
  } catch {
    copied.value = ""
  }
}

onMounted(() => {
  offLog = window.api.cli.onInstallLog((line) => (lastLine.value = line))
  refresh()
})
onBeforeUnmount(() => {
  offLog()
  clearTimeout(copyTimer)
})
</script>

<style scoped>
.requires {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.tag {
  padding: 1px var(--space-2);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.state {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--meter-green, var(--accent));
}

.strong {
  color: var(--text-primary);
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
  color: var(--danger);
}

.well {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  max-width: 360px;
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
  background: var(--surface-0);
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.cmd {
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.prompt {
  margin-right: var(--space-2);
  color: var(--text-tertiary);
}

.copy {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.copy:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.copy:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.log {
  margin: 0;
  max-width: 360px;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
