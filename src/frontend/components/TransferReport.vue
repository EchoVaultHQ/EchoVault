<template>
  <PromptDialog
    :open="!!report"
    :title="report?.title ?? ''"
    :message="report?.message ?? ''"
    :confirm-label="t('transfer.done')"
    @confirm="report = null"
    @cancel="report = null"
  >
    <template v-if="report?.folders.length">
      <p class="report-head">{{ t("transfer.missingFolders") }}</p>
      <ul class="report-list">
        <li v-for="folder in report.folders" :key="folder">{{ folder }}</li>
      </ul>
    </template>
    <template v-if="report?.lines.length">
      <p class="report-head">{{ t("transfer.notFound") }}</p>
      <ul class="report-list" tabindex="0">
        <li v-for="(line, i) in report.lines" :key="i">{{ line }}</li>
      </ul>
    </template>
  </PromptDialog>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import PromptDialog from "./ui/PromptDialog.vue"
import { report } from "../utils/useTransfer.js"

const { t } = useI18n()
</script>

<style scoped>
.report-head {
  margin: 0 0 var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.report-list {
  max-height: 30vh;
  overflow: auto;
  margin: 0 0 var(--space-4);
  padding-left: var(--space-5);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
</style>
