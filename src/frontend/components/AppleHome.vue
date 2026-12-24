<template>
  <div class="apple-home">
    <section v-if="spotlight" class="spotlight" :style="tintStyle" :aria-label="spotlight.name">
      <Cover class="spot-cover" :src="coverSrc(spotlight)" alt="" radius="lg" :thumb-width="512" />
      <div class="spot-info">
        <h2 class="spot-title">{{ spotlight.name }}</h2>
        <p v-if="spotlight.subtitle" class="spot-sub">{{ spotlight.subtitle }}</p>
        <p class="spot-meta">{{ recentTitle }} · {{ t(`apple.kind.${kindOf(spotlight)}`) }}</p>
        <div class="spot-actions">
          <BaseButton variant="primary" @click="emit('play', spotlight)">
            <Play :size="16" fill="currentColor" aria-hidden="true" />
            {{ t("apple.play") }}
          </BaseButton>
          <BaseButton @click="emit('open', spotlight)">{{ t("apple.view") }}</BaseButton>
        </div>
      </div>
    </section>

    <Shelf v-for="shelf in rest" :key="shelf.id" :title="shelf.title" :rows="shelf.layout === 'cards' ? 1 : 3">
      <template v-if="shelf.layout === 'cards'">
        <EntityCard
          v-for="(item, i) in shelf.items"
          :key="item.id"
          :animate="false"
          :index="i"
          :title="item.name"
          :subtitle="item.subtitle"
          :cover="coverSrc(item)"
          :play-label="t('apple.play')"
          @open="emit('open', item)"
          @play="emit('play', item)"
        />
      </template>
      <template v-else>
        <div v-for="(item, i) in shelf.items" :key="item.id" class="row" @click="emit('open', item)">
          <span v-if="shelf.layout === 'ranked'" class="rank">{{ i + 1 }}</span>
          <Cover :src="coverSrc(item)" alt="" :size="56" radius="sm" :thumb-width="128" />
          <button class="row-open" type="button">
            <span class="row-title">{{ item.name }}</span>
            <span class="row-sub">{{ item.subtitle }}</span>
          </button>
          <IconButton class="row-play" :label="`${t('apple.play')} ${item.name}`" @click.stop="emit('play', item)">
            <Play :size="16" fill="currentColor" />
          </IconButton>
        </div>
      </template>
    </Shelf>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { Play } from "@lucide/vue"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import Cover from "./ui/Cover.vue"
import BaseButton from "./ui/BaseButton.vue"
import IconButton from "./ui/IconButton.vue"
import { extractPalette } from "../utils/palette.js"
import { kindOf } from "../utils/appleKind.js"

const props = defineProps({ shelves: { type: Array, required: true } })
const emit = defineEmits(["open", "play"])
const { t } = useI18n()

const coverSrc = (item) => (item.cover ? `echovault://${item.cover}` : "")

// Stations and other kinds have no page or track list yet, so they would be dead cards.
const usable = computed(() =>
  props.shelves.map((s) => ({ ...s, items: s.items.filter((x) => kindOf(x)) })).filter((s) => s.items.length)
)
const recent = computed(() => usable.value.find((s) => s.id === "recent-played"))
const recentTitle = computed(() => recent.value?.title || "")
const spotlight = computed(() => recent.value?.items[0] || null)

function layoutOf(id) {
  if (id === "recent-played") return "compact"
  return id.startsWith("chart-albums") ? "ranked" : "cards"
}

const rest = computed(() =>
  usable.value
    .map((s) => ({ ...s, layout: layoutOf(s.id), items: s.id === "recent-played" ? s.items.slice(1) : s.items }))
    .filter((s) => s.items.length)
)

const tint = ref("")
const tintStyle = computed(() => (tint.value ? { "--spot-tint": tint.value } : {}))
let token = 0
watch(
  () => spotlight.value?.cover,
  async (cover) => {
    const mine = ++token
    const c = cover ? (await extractPalette(cover))?.vibrant : null
    if (mine === token) tint.value = c ? `${c.r}, ${c.g}, ${c.b}` : ""
  },
  { immediate: true }
)
</script>

<style scoped>
.apple-home {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  container-type: inline-size;
}

.spotlight {
  --spot-tint: 120, 120, 120;
  display: flex;
  align-items: flex-end;
  gap: var(--space-6);
  padding: var(--space-5);
  border-radius: var(--radius-xl);
  border: 1px solid var(--border-strong);
  background: linear-gradient(115deg, rgba(var(--spot-tint), 0.34), rgba(var(--spot-tint), 0.08) 75%), var(--surface-2);
}

.spot-cover {
  width: 232px;
  height: 232px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 20px 48px -12px rgba(0, 0, 0, 0.6);
}

.spot-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.spot-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 5cqi, 3.5rem);
  line-height: 1.08;
  letter-spacing: -0.02em;
  text-wrap: balance;
  overflow-wrap: anywhere;
  color: var(--text-primary);
}

.spot-sub {
  margin: 0;
  font-size: var(--font-size-base);
  font-weight: 600;
  color: var(--text-primary);
}

.spot-meta {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.spot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

@container (max-width: 640px) {
  .spotlight {
    gap: var(--space-4);
    padding: var(--space-4);
  }
  .spot-cover {
    width: 140px;
    height: 140px;
  }
}

.row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

.row:hover,
.row:focus-within {
  background: var(--surface-2);
}

.rank {
  width: 2ch;
  flex: none;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

.row-open {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row-open:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.row-title,
.row-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.row-sub {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.row-play {
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.row:hover .row-play,
.row:focus-within .row-play {
  opacity: 1;
}
</style>
