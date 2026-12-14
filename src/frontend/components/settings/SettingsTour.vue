<template>
  <SettingCard
    id="setting-tour"
    :title="t('settings.general.tour.title')"
    :description="t('settings.general.tour.description')"
  >
    <template #icon><Compass :size="22" /></template>
    <template #actions>
      <BaseButton size="sm" @click="tour.start()">{{ t("settings.general.tour.replay") }}</BaseButton>
    </template>
  </SettingCard>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { Compass } from "@lucide/vue"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"
import { useTourStore } from "../../store/tour.js"

const { t } = useI18n()
const tour = useTourStore()
</script>
