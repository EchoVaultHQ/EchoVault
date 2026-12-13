<template>
  <SettingCard
    id="setting-language"
    :title="t('settings.language.displayLanguage.title')"
    :description="t('settings.language.displayLanguage.description')"
  >
    <template #icon><Languages :size="22" /></template>

    <OptionList
      :model-value="locale"
      :options="options"
      :aria-label="t('settings.language.displayLanguage.title')"
      @update:model-value="setLanguage"
    />
  </SettingCard>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { Languages } from "@lucide/vue"
import SettingCard from "../ui/SettingCard.vue"
import OptionList from "../ui/OptionList.vue"

const { locale, t } = useI18n()

// The active i18n locale is the single source of truth; storage only persists it.
const options = computed(() =>
  ["en", "ja"].map((code) => ({
    value: code,
    label: t(`settings.language.languages.${code}.name`),
    hint: t(`settings.language.languages.${code}.native`),
  })),
)

function setLanguage(lang) {
  locale.value = lang
  try {
    localStorage.setItem("locale", lang)
  } catch {
    // storage unavailable: the choice still applies for this session
  }
}
</script>
