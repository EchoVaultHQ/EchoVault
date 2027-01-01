<template>
  <SettingsSection :title="t('settings.general.title')" :description="t('settings.general.description')">
    <SettingsProfile />
    <SettingsLanguage />
    <SettingsInsights />
    <SettingsBackup />
    <SettingsCloseButton />
    <SettingsTour />
  </SettingsSection>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingsProfile from "./SettingsProfile.vue"
import SettingsLanguage from "./SettingsLanguage.vue"
import SettingsTour from "./SettingsTour.vue"
import SettingsBackup from "./SettingsBackup.vue"
import SettingsInsights from "./SettingsInsights.vue"
import SettingsCloseButton from "./SettingsCloseButton.vue"

const { t } = useI18n()
</script>
