<template>
  <div class="strip-wrap">
    <div class="head">
      <span id="enh-playlist-label" class="label">{{ t("enhanceStudio.addToPlaylist") }}</span>
      <span class="hint">{{ selectedName }}</span>
    </div>
    <div class="strip" role="radiogroup" aria-labelledby="enh-playlist-label">
      <button
        type="button"
        role="radio"
        class="item"
        :class="{ on: modelValue === null }"
        :aria-checked="modelValue === null ? 'true' : 'false'"
        data-playlist="none"
        @click="$emit('update:modelValue', null)"
      >
        <span class="art art-none"><Ban :size="20" /></span>
        <span class="name">{{ t("enhanceStudio.enhancedOnly") }}</span>
      </button>

      <form v-if="creating" class="item new-form" @submit.prevent="submitNew">
        <span class="art art-none"><Plus :size="20" /></span>
        <input
          ref="nameInput"
          v-model="newName"
          class="new-input"
          type="text"
          :placeholder="t('enhanceStudio.newPlaylistName')"
          :aria-label="t('enhanceStudio.newPlaylistName')"
          @keydown.esc.prevent="cancelNew"
          @blur="onBlur"
        />
      </form>
      <button v-else type="button" class="item" data-action="new-playlist" @click="startNew">
        <span class="art art-new"><Plus :size="20" /></span>
        <span class="name">{{ t("enhanceStudio.newPlaylist") }}</span>
      </button>

      <button
        v-for="p in playlists"
        :key="p.id"
        type="button"
        role="radio"
        class="item"
        :class="{ on: modelValue === p.id }"
        :aria-checked="modelValue === p.id ? 'true' : 'false'"
        :data-playlist="p.id"
        :title="p.name"
        @click="$emit('update:modelValue', p.id)"
      >
        <span class="art">
          <Cover v-if="p.coverUrl" :src="p.coverUrl" :size="72" radius="md" :thumb-width="160" />
          <span v-else class="art-default"><Music :size="22" /></span>
          <span v-if="modelValue === p.id" class="tick" aria-hidden="true"><Check :size="12" /></span>
        </span>
        <span class="name">{{ p.name }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Ban, Check, Music, Plus } from "@lucide/vue"
import Cover from "../ui/Cover.vue"

const props = defineProps({
  playlists: { type: Array, default: () => [] },
  modelValue: { type: Number, default: null },
})
const emit = defineEmits(["update:modelValue", "create"])
const { t } = useI18n()

const creating = ref(false)
const newName = ref("")
const nameInput = ref(null)

const selectedName = computed(() => {
  if (props.modelValue === null) return t("enhanceStudio.enhancedOnly")
  return props.playlists.find((p) => p.id === props.modelValue)?.name ?? ""
})

async function startNew() {
  creating.value = true
  newName.value = ""
  await nextTick()
  nameInput.value?.focus()
}
function cancelNew() {
  creating.value = false
}
function onBlur() {
  if (!newName.value.trim()) creating.value = false
}
function submitNew() {
  const name = newName.value.trim()
  if (!name) return
  creating.value = false
  emit("create", name)
}
</script>

<style scoped>
.strip-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}
.label {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}
.strip {
  display: flex;
  gap: var(--space-3);
  overflow-x: auto;
  padding: 4px 4px var(--space-2);
  scroll-snap-type: x proximity;
}
.item {
  flex: none;
  width: 76px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  scroll-snap-align: start;
}
.art {
  position: relative;
  display: block;
  width: 72px;
  height: 72px;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--surface-2);
  transition: transform var(--dur-fast) var(--ease-out);
}
.art-none,
.art-new,
.art-default {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
}
.art-none {
  border: 1px solid var(--border-strong);
  background: transparent;
}
.art-new {
  border: 1px dashed var(--border-strong);
  background: transparent;
  color: var(--text-primary);
}
.art-default {
  width: 100%;
  height: 100%;
}
.item:hover .art {
  transform: translateY(-2px);
}
.item.on {
  color: var(--accent);
}
.item.on .art {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.item:focus-visible {
  outline: none;
}
.item:focus-visible .art {
  outline: 2px solid var(--text-primary);
  outline-offset: 3px;
}
.tick {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-contrast);
}
.name {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  font-size: var(--font-size-xs);
}
.new-form {
  cursor: default;
}
.new-input {
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  background: var(--surface-2);
  color: var(--text-primary);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-xs);
}
.new-input:focus-visible {
  outline: none;
}
@media (prefers-reduced-motion: reduce) {
  .item:hover .art { transform: none; }
}
</style>
