<template>
  <span class="engine-wrap">
    <button
      ref="chipEl"
      class="engine-chip"
      :class="{ native: isNative, busy: switching }"
      :aria-expanded="open ? 'true' : 'false'"
      :title="t('engineChip.title')"
      @click="open = !open"
    >
      <Cpu :size="11" aria-hidden="true" />
      <span>{{ isNative ? t("engineChip.nativeShort") : t("engineChip.webShort") }}</span>
    </button>

    <Popover v-model:open="open" :anchor="chipEl" placement="top">
      <div class="engine-panel">
        <p class="engine-title t-caption">{{ t("engineChip.title") }}</p>

        <div class="engine-options" role="radiogroup" :aria-label="t('engineChip.title')">
          <button
            v-for="opt in options"
            :key="opt.id"
            class="engine-option"
            :class="{ active: player.playbackEngine === opt.id }"
            role="radio"
            :aria-checked="player.playbackEngine === opt.id ? 'true' : 'false'"
            :disabled="switching"
            @click="choose(opt.id)"
          >
            <span class="option-text">
              <span class="option-name">{{ opt.name }}</span>
              <span class="option-note">{{ opt.note }}</span>
            </span>
            <Check v-if="player.playbackEngine === opt.id" :size="16" />
          </button>
        </div>

        <p v-if="statusMessage" class="engine-status" :class="{ error: failed }" role="status">
          {{ statusMessage }}
        </p>

        <ol class="info">
          <li v-for="row in info" :key="row.label" class="info-row">
            <span class="info-label">{{ row.label }}</span>
            <span class="info-value t-mono">{{ row.value }}</span>
          </li>
        </ol>
      </div>
    </Popover>
  </span>
</template>

<script setup>
import { computed, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Cpu, Check } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import Popover from "./Popover.vue"

const { t } = useI18n()
const player = usePlayerStore()
const open = ref(false)
const chipEl = ref(null)

const isNative = computed(() => player.playbackEngine === "native")
const switching = computed(() => ["installing", "starting"].includes(player.engineSwitch.phase))
const failed = computed(() => player.engineSwitch.phase === "failed")

// Standard is the default; the native engine is opt-in.
const options = computed(() => [
  { id: "web", name: t("engineChip.web"), note: t("engineChip.webNote") },
  { id: "native", name: t("engineChip.native"), note: t("engineChip.nativeNote") },
])

async function choose(id) {
  if (id === player.playbackEngine) return
  await player.setPlaybackEngine(id)
}

const statusMessage = computed(() => {
  const { phase, pct, error } = player.engineSwitch
  if (phase === "installing") {
    return pct == null ? t("settings.audio.engine.installingUnknown") : t("settings.audio.engine.installing", { pct })
  }
  if (phase === "starting") return t("settings.audio.engine.starting")
  if (phase === "failed") return t("settings.audio.engine.failed", { error })
  return ""
})

const outputName = computed(() => {
  const device = player.outputDevices?.find((d) => d.deviceId === player.outputDeviceId)
  return player.outputDeviceId && device?.label ? device.label : t("signal.defaultDevice")
})

const info = computed(() => {
  const rows = [
    { label: t("engineChip.active"), value: isNative.value ? t("engineChip.native") : t("engineChip.web") },
  ]
  if (isNative.value) {
    const { version, protocolVersion, state } = player.engineInfo
    rows.push({ label: t("engineChip.version"), value: version ? `echovault-engine ${version}` : "—" })
    if (protocolVersion != null) rows.push({ label: t("engineChip.protocol"), value: `v${protocolVersion}` })
    rows.push({ label: t("engineChip.state"), value: state ? t(`engineChip.states.${state}`, state) : "—" })
  } else {
    rows.push({ label: t("engineChip.version"), value: t("engineChip.webVersion") })
  }
  rows.push({ label: t("engineChip.output"), value: outputName.value })
  rows.push({ label: t("engineChip.default"), value: t("engineChip.web") })
  return rows
})
</script>

<style scoped>
.engine-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-family: var(--font-mono);
  font-size: 0.68rem;
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.engine-chip:hover {
  color: var(--text-primary);
  border-color: var(--text-tertiary);
}

.engine-chip.native {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}

.engine-chip.busy {
  opacity: 0.6;
  cursor: progress;
}

/* A fixed width, so a long error message wraps instead of stretching the popover. */
.engine-panel {
  width: min(22rem, 90vw);
}

.engine-title {
  margin: 0 0 var(--space-2);
  text-transform: uppercase;
}

.engine-options {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.engine-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.engine-option:hover:not(:disabled) {
  border-color: var(--border-strong);
}

.engine-option:disabled {
  opacity: 0.6;
  cursor: progress;
}

.engine-option.active {
  border-color: var(--accent);
}

.engine-option svg {
  color: var(--accent);
  flex-shrink: 0;
}

.option-text {
  display: flex;
  flex-direction: column;
}

.option-name {
  font-size: var(--font-size-sm);
  font-weight: 600;
}

.option-note {
  font-size: 0.72rem;
  color: var(--text-tertiary);
}

.engine-status {
  margin: var(--space-2) 0 0;
  font-size: 0.78rem;
  color: var(--text-secondary);
  overflow-wrap: anywhere; /* error text contains a long download URL */
}

.engine-status.error {
  color: #e5484d;
}

.info {
  list-style: none;
  margin: var(--space-3) 0 0;
  padding: 0;
}

.info-row {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-1) 0;
  font-size: var(--font-size-sm);
}

.info-row + .info-row {
  border-top: 1px solid var(--border-subtle);
}

.info-label {
  color: var(--text-secondary);
}

.info-value {
  color: var(--text-primary);
  text-align: right;
  font-size: 0.78rem;
  overflow-wrap: anywhere;
  min-width: 0;
}
</style>
