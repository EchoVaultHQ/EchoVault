<template>
  <SettingCard id="setting-backup" :title="t('transfer.backup.title')" :description="t('transfer.backup.description')">
    <div class="backup-actions">
      <BaseButton variant="secondary" data-action="backup" @click="exportBackup">{{ t("transfer.backup.export") }}</BaseButton>
      <BaseButton variant="secondary" data-action="restore" @click="restoreBackup">{{ t("transfer.backup.restore") }}</BaseButton>
    </div>
  </SettingCard>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import SettingCard from "../ui/SettingCard.vue"
import BaseButton from "../ui/BaseButton.vue"
import { useTransfer } from "../../utils/useTransfer.js"

const { t } = useI18n()
const { exportBackup, restoreBackup } = useTransfer()
</script>

<style scoped>
.backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}
</style>
