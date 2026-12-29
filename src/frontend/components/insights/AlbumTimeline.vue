<template>
  <!-- covers stacked over the years, several years to a column when space is tight -->
  <div ref="box" class="timeline">
    <p class="caption" aria-live="polite">{{ active ? label(active) : t("insights.pickCover") }}</p>
    <div class="columns" role="group" :aria-label="t('insights.timeline')" @keydown="onKeydown" @mouseleave="active = null">
      <div v-for="(column, c) in shown" :key="column.from" class="column">
        <div class="stack">
          <button
            v-for="(album, i) in column.visible"
            :key="album.key"
            type="button"
            class="album"
            :class="{ playing: album.key === playing }"
            :data-at="`${c}:${i}`"
            :tabindex="`${c}:${i}` === tabStop ? 0 : -1"
            :aria-label="album.key === playing ? `${t('insights.nowPlaying')}: ${label(album)}` : label(album)"
            :aria-current="album.key === playing ? 'true' : undefined"
            :title="label(album)"
            @mouseenter="active = album"
            @focus="(active = album), (focused = `${c}:${i}`)"
            @click="emit('open', album)"
          >
            <Cover :src="coverSrc(album.cover)" :size="SIZE" :thumb-width="96" />
          </button>
          <button
            v-if="column.hidden"
            type="button"
            class="more"
            :data-at="`${c}:${column.visible.length}`"
            :tabindex="`${c}:${column.visible.length}` === tabStop ? 0 : -1"
            :aria-label="t('insights.moreAlbums', { n: column.hidden, range: column.range })"
            :title="t('insights.moreAlbums', { n: column.hidden, range: column.range })"
            @focus="focused = `${c}:${column.visible.length}`"
            @click="emit('range', column)"
          >
            +{{ column.hidden }}
          </button>
        </div>
        <span class="year">{{ column.from }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import Cover from "../ui/Cover.vue"
import { coverSrc } from "../../utils/sourcePath.js"
import { yearColumns } from "./library.js"

const props = defineProps({
  albums: { type: Array, required: true }, // dated, sorted by year
  playing: { type: String, default: null }, // album key
})
const emit = defineEmits(["open", "range"])
const { t } = useI18n()

const SIZE = 36
const CELL = SIZE + 4
const ROWS = 3
const box = ref(null)
const width = ref(800)
const active = ref(null)
const focused = ref("0:0")

const columns = computed(() => yearColumns(props.albums, width.value, CELL))
const shown = computed(() => {
  const across = Math.max(1, Math.floor((width.value / columns.value.length - 4) / CELL))
  const limit = across * ROWS
  return columns.value.map((column) => {
    // the playing album is never the one folded away
    const list = [...column.albums].sort((a, b) => (b.key === props.playing) - (a.key === props.playing))
    const visible = list.length > limit ? list.slice(0, limit - 1) : list
    const to = column.to
    return {
      ...column,
      visible,
      hidden: list.length - visible.length,
      range: to > column.from ? `${column.from}–${to}` : String(column.from),
    }
  })
})
const sizes = computed(() => shown.value.map((c) => c.visible.length + (c.hidden ? 1 : 0)))
// one Tab stop for the whole chart, on the last button that had focus
const tabStop = computed(() => {
  const [c, i] = focused.value.split(":").map(Number)
  if (i < sizes.value[c]) return focused.value
  return `${sizes.value.findIndex((n) => n)}:0`
})

const label = (album) => `${album.year} · ${album.artist} — ${album.title}`

async function onKeydown(event) {
  const at = event.target.dataset?.at
  if (!at) return
  let [c, i] = at.split(":").map(Number)
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (step) {
    let next = c + step
    while (sizes.value[next] === 0) next += step
    if (sizes.value[next] === undefined) return
    c = next
    i = Math.min(i, sizes.value[c] - 1)
  } else if (event.key === "ArrowUp") i = Math.min(i + 1, sizes.value[c] - 1)
  else if (event.key === "ArrowDown") i = Math.max(i - 1, 0)
  else return
  event.preventDefault()
  focused.value = `${c}:${i}`
  await nextTick()
  box.value?.querySelector(`[data-at="${c}:${i}"]`)?.focus()
}

let resizeObserver
onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    if (box.value?.clientWidth) width.value = box.value.clientWidth
  })
  resizeObserver.observe(box.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<style scoped>
.caption {
  overflow: hidden;
  margin: 0 0 var(--space-2);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.columns {
  display: flex;
  align-items: flex-end;
}
.column {
  flex: 1;
  min-width: 0;
  text-align: center;
}
.stack {
  display: flex;
  flex-flow: row wrap-reverse;
  align-content: flex-start;
  justify-content: center;
  gap: 4px;
  padding-bottom: var(--space-1);
  border-bottom: 1px solid var(--surface-3);
}
.album,
.more {
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--text-primary);
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
}
.album:focus-visible,
.more:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.album.playing {
  outline: 3px solid var(--accent);
  outline-offset: 1px;
}
.year {
  color: var(--text-secondary);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}
</style>
