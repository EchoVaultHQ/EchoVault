<template>
  <SettingsSection :title="t('settings.general.title')" :description="t('settings.general.description')">
    <SettingsProfile />
    <SettingsLanguage />
  </SettingsSection>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingsProfile from "./SettingsProfile.vue"
import SettingsLanguage from "./SettingsLanguage.vue"

const { t } = useI18n()
</script>
