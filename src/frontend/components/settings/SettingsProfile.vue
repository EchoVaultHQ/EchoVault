<template>
  <SettingCard
    id="setting-profile"
    :title="t('settings.profile.title')"
    :description="t('settings.profile.description')"
  >
    <template #icon><User :size="22" /></template>

    <div class="name-row">
      <input
        class="text-input"
        type="text"
        maxlength="40"
        autocomplete="off"
        :aria-label="t('settings.profile.usernameLabel')"
        :placeholder="t('settings.profile.usernamePlaceholder')"
        v-model="usernameInput"
        @blur="saveName"
        @keyup.enter="saveName"
      />
      <span class="saved" role="status">{{ saved ? t("settings.profile.usernameSaved") : "" }}</span>
    </div>

    <div class="avatar-row">
      <div class="avatar-preview">
        <img v-if="profileStore.avatarUrl" :src="profileStore.avatarUrl" :alt="t('settings.profile.avatarAlt')" />
        <CircleUser v-else :size="28" aria-hidden="true" />
      </div>
      <BaseButton size="sm" @click="profileStore.pickAvatar()">{{ t("settings.profile.chooseImage") }}</BaseButton>
      <BaseButton v-if="profileStore.avatarUrl" size="sm" variant="ghost" @click="profileStore.clearAvatar()">
        {{ t("settings.profile.removeImage") }}
      </BaseButton>
    </div>
  </SettingCard>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { User, CircleUser } from "@lucide/vue"
import { useProfileStore } from "../../store/profile.js"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"

const { t } = useI18n()
const profileStore = useProfileStore()
const usernameInput = ref(profileStore.username)
const saved = ref(false)
let savedTimer = null

watch(
  () => profileStore.username,
  (val) => {
    usernameInput.value = val
  },
)

// Saves only when the name actually changed, then confirms it.
async function saveName() {
  const next = usernameInput.value.trim()
  usernameInput.value = next
  if (next === profileStore.username) return
  await profileStore.setUsername(next)
  saved.value = true
  clearTimeout(savedTimer)
  savedTimer = setTimeout(() => (saved.value = false), 2000)
}

onBeforeUnmount(() => clearTimeout(savedTimer))
</script>

<style scoped>
.name-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.text-input {
  display: block;
  width: 100%;
  max-width: 320px;
  padding: var(--space-3) var(--space-4);
  font-size: var(--font-size-sm);
}

.saved {
  min-width: 5ch;
  font-size: var(--font-size-xs);
  color: var(--success);
}

.avatar-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.avatar-preview {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--accent);
  flex-shrink: 0;
}

.avatar-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
