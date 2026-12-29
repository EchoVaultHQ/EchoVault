<template>
  <SettingCard id="setting-insights" :title="t('insights.settingTitle')" :description="t('insights.optIn')">
    <template #actions>
      <ToggleSwitch :model-value="enabled" :aria-label="t('insights.settingTitle')" @update:model-value="set" />
    </template>
  </SettingCard>
</template>

<script setup>
import { onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"

const { t } = useI18n()
const enabled = ref(false)

onMounted(async () => {
  enabled.value = Boolean((await window.api.analytics.libraryStatus())?.lookupEnabled)
})

async function set(on) {
  enabled.value = on
  await window.api.analytics.setLookup(on)
}
</script>
