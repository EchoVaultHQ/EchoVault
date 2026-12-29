<template>
  <SettingsSection :title="t('settings.general.title')" :description="t('settings.general.description')">
    <SettingsProfile />
    <SettingsLanguage />
    <SettingsInsights />
    <SettingsTour />
  </SettingsSection>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingsProfile from "./SettingsProfile.vue"
import SettingsLanguage from "./SettingsLanguage.vue"
import SettingsTour from "./SettingsTour.vue"
import SettingsInsights from "./SettingsInsights.vue"

const { t } = useI18n()
</script>
