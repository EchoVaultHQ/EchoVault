<template>
  <SettingCard id="setting-close-button" :title="t('settings.general.close.title')" :description="t('settings.general.close.description')">
    <template #actions>
      <ToggleSwitch :model-value="quits" :aria-label="t('settings.general.close.title')" @update:model-value="set" />
    </template>
  </SettingCard>
</template>

<script setup>
import { onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"

const { t } = useI18n()
const quits = ref(false)

onMounted(async () => {
  quits.value = Boolean(await window.api.getCloseQuits?.())
})

async function set(on) {
  quits.value = Boolean(await window.api.setCloseQuits(on))
}
</script>
