<template>
  <div v-if="open" class="smart-overlay" @mousedown.self="emit('cancel')">
    <form
      class="smart-dialog anim-rise"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-title"
      @submit.prevent="save"
      @keydown.esc.stop="emit('cancel')"
    >
      <h2 id="smart-title">{{ initial?.id ? t("smart.edit") : t("smart.new") }}</h2>

      <input ref="nameEl" v-model="name" name="name" class="smart-input" maxlength="80" :placeholder="t('smart.name')" :aria-label="t('smart.name')" />

      <div class="smart-line">
        <span>{{ t("smart.match") }}</span>
        <Select v-model="match" :options="options(['all', 'any'], 'smart')" :aria-label="t('smart.match')" />
      </div>

      <div v-for="(rule, i) in rules" :key="rule.key" class="smart-rule">
        <Select
          :model-value="rule.field"
          :options="options(Object.keys(OPS), 'smart.fields')"
          :aria-label="t('smart.field')"
          @update:model-value="setField(rule, $event)"
        />
        <Select v-model="rule.op" :options="options(OPS[rule.field], 'smart.ops')" :aria-label="t('smart.operator')" />
        <Select v-if="rule.field === 'liked'" v-model="rule.value" :options="yesNo" :aria-label="t('smart.value')" />
        <!-- "contains" is for part of a name, so it stays typed -->
        <Select
          v-else-if="rule.field === 'genre' && rule.op !== 'contains' && genres.length"
          v-model="rule.value"
          data-value="genre"
          :options="genreOptions(rule.value)"
          :placeholder="t('smart.value')"
          :aria-label="t('smart.value')"
        />
        <input
          v-else
          v-model="rule.value"
          name="value"
          class="smart-input"
          :type="NUMERIC.has(rule.field) ? 'number' : 'text'"
          min="0"
          :aria-label="t('smart.value')"
        />
        <IconButton type="button" :label="t('smart.removeRule')" :disabled="rules.length === 1" @click="rules.splice(i, 1)">
          <X :size="14" />
        </IconButton>
      </div>
      <BaseButton variant="ghost" size="sm" @click="rules.push(blank())">
        <Plus :size="14" /> {{ t("smart.addRule") }}
      </BaseButton>

      <div class="smart-line">
        <span>{{ t("smart.sort") }}</span>
        <Select v-model="sort" :options="options(SORTS, 'smart.sorts')" :aria-label="t('smart.sort')" />
        <span>{{ t("smart.limit") }}</span>
        <input v-model="limit" name="limit" class="smart-input smart-limit" type="number" min="0" :aria-label="t('smart.limit')" />
      </div>

      <div class="smart-actions">
        <BaseButton variant="ghost" @click="emit('cancel')">{{ t("common.cancel") }}</BaseButton>
        <BaseButton type="submit" variant="primary" :disabled="!ready">{{ t("common.save") }}</BaseButton>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { Plus, X } from "@lucide/vue"
import BaseButton from "./ui/BaseButton.vue"
import IconButton from "./ui/IconButton.vue"
import Select from "./ui/Select.vue"

// Keep in step with FIELDS and SORTS in backend/db/smartRules.js.
const OPS = {
  genre: ["is", "isNot", "contains"],
  artist: ["is", "isNot", "contains"],
  albumArtist: ["is", "isNot", "contains"],
  year: ["is", "gte", "lte"],
  plays: ["is", "gte", "lte"],
  liked: ["is"],
  lastPlayed: ["within", "notWithin"],
}
const SORTS = ["title", "artist", "year", "plays", "lastPlayed", "random"]
const NUMERIC = new Set(["year", "plays", "lastPlayed"])

const props = defineProps({
  open: { type: Boolean, default: false },
  // { id, name, rules } when editing
  initial: { type: Object, default: null },
})
const emit = defineEmits(["save", "cancel"])
const { t } = useI18n()

let keys = 0
const blank = () => ({ key: ++keys, field: "genre", op: "is", value: "" })
const options = (values, prefix) => values.map((value) => ({ value, label: t(`${prefix}.${value}`) }))
const yesNo = computed(() => [
  { value: "true", label: t("smart.yes") },
  { value: "false", label: t("smart.no") },
])

// what the library holds, so nobody has to remember the names
const genres = ref([])
// a saved genre no song has any more still shows in its rule
const genreOptions = (current) =>
  [...new Set([...genres.value, ...(current ? [current] : [])])].map((value) => ({ value, label: value }))

async function loadGenres() {
  try {
    genres.value = (await window.api.getGenres()) ?? []
  } catch (err) {
    window.api.error?.(`SmartPlaylistDialog :: genres failed: ${err?.message ?? err}`)
  }
}

const name = ref("")
const match = ref("all")
const rules = ref([])
const sort = ref("title")
const limit = ref(0)
const nameEl = ref(null)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    loadGenres()
    const spec = props.initial?.rules
    name.value = props.initial?.name ?? ""
    match.value = spec?.match ?? "all"
    sort.value = spec?.sort ?? "title"
    limit.value = spec?.limit ?? 0
    rules.value = spec?.rules?.length ? spec.rules.map((r) => ({ ...r, key: ++keys, value: String(r.value) })) : [blank()]
    await nextTick()
    nameEl.value?.focus()
  },
  { immediate: true }
)

function setField(rule, field) {
  Object.assign(rule, { field, op: OPS[field][0], value: field === "liked" ? "true" : "" })
}

const ready = computed(() => name.value.trim() && rules.value.every((r) => String(r.value).trim() !== ""))

function save() {
  if (!ready.value) return
  emit("save", {
    id: props.initial?.id,
    name: name.value.trim(),
    rules: {
      match: match.value,
      sort: sort.value,
      limit: Number(limit.value) || 0,
      // eslint-disable-next-line no-unused-vars
      rules: rules.value.map(({ key, value, ...rule }) => ({ ...rule, value: String(value).trim() })),
    },
  })
}
</script>

<style scoped>
.smart-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--surface-0) 70%, transparent);
}

.smart-dialog {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  width: min(600px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow-y: auto;
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.smart-dialog h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
}

.smart-input {
  width: 100%;
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font: inherit;
}

.smart-input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.smart-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.smart-limit {
  width: 90px;
}

.smart-rule {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr auto;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
}

.smart-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
  width: 100%;
}
</style>
