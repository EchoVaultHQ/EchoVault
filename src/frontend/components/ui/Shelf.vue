<template>
  <section class="shelf" :aria-label="title">
    <header class="shelf-header">
      <h2 class="shelf-title">{{ title }}</h2>
      <div class="shelf-controls">
        <button v-if="playLabel" class="shelf-action" type="button" @click="emit('play')">
          <Play :size="12" fill="currentColor" />
          {{ playLabel }}
        </button>
        <button v-if="actionLabel" class="shelf-action" type="button" @click="emit('action')">
          {{ actionLabel }}
        </button>
        <template v-if="overflowing">
          <button
            class="shelf-arrow"
            type="button"
            :aria-label="prevLabel"
            :disabled="atStart"
            @click="scrollByPage(-1)"
          >
            <ChevronLeft :size="16" />
          </button>
          <button
            class="shelf-arrow"
            type="button"
            :aria-label="nextLabel"
            :disabled="atEnd"
            @click="scrollByPage(1)"
          >
            <ChevronRight :size="16" />
          </button>
        </template>
      </div>
    </header>
    <div ref="row" class="shelf-row" :class="{ 'fade-end': overflowing && !atEnd, stacked: rows > 1 }" :style="rows > 1 ? { '--rows': rows } : null" @scroll.passive="measure">
      <slot />
    </div>
  </section>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue"
import { ChevronLeft, ChevronRight, Play } from "@lucide/vue"

defineProps({
  title: { type: String, required: true },
  actionLabel: { type: String, default: "" },
  // Shows a "play shelf" control in the header when set.
  playLabel: { type: String, default: "" },
  // > 1 stacks compact rows into horizontally scrolling columns.
  rows: { type: Number, default: 1 },
  prevLabel: { type: String, default: "Scroll left" },
  nextLabel: { type: String, default: "Scroll right" },
})
const emit = defineEmits(["action", "play"])

const row = ref(null)
const overflowing = ref(false)
const atStart = ref(true)
const atEnd = ref(false)
let observer = null

function measure() {
  const el = row.value
  if (!el) return
  overflowing.value = el.scrollWidth > el.clientWidth + 1
  atStart.value = el.scrollLeft <= 1
  atEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
}

function scrollByPage(dir) {
  const el = row.value
  if (!el) return
  const reduced = document.documentElement.dataset.motion === "reduced"
  el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduced ? "auto" : "smooth" })
}

onMounted(async () => {
  await nextTick()
  measure()
  if (typeof ResizeObserver !== "undefined" && row.value) {
    observer = new ResizeObserver(measure)
    observer.observe(row.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.shelf {
  /* cards pad their art: bleed by that much so art and titles sit on the page's edge */
  margin-inline: calc(-1 * var(--space-3));
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shelf-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 0 var(--space-3);
}

.shelf-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-weight: 600;
  font-size: var(--font-size-lg);
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.shelf-controls {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.shelf-action {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-secondary);
  font-size: var(--font-size-xs);
  font-weight: 600;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out);
}

.shelf-action:hover {
  color: var(--text-primary);
}

.shelf-arrow {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  background: var(--surface-1);
  color: var(--text-primary);
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    opacity var(--dur-fast) var(--ease-out);
}

.shelf-arrow:hover:not(:disabled) {
  background: var(--surface-2);
}

.shelf-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}

.shelf-action:focus-visible,
.shelf-arrow:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.shelf-row {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(168px, 190px);
  gap: var(--space-1);
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
  /* overflow-x makes the row clip on y too, which cut off the card's hover lift,
     border and shadow. Pad the row out and pull it back with negative margins so
     the layout stays put and the hover state has room to draw. */
  padding: var(--space-2) var(--space-2) var(--space-5);
  margin: calc(var(--space-2) * -1) calc(var(--space-2) * -1) calc((var(--space-5) - var(--space-1)) * -1);
  scroll-padding-inline: var(--space-2);
}

/* soft edge hint that more cards are off to the right */
.shelf-row.fade-end {
  -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 48px), transparent);
  mask-image: linear-gradient(90deg, #000 calc(100% - 48px), transparent);
}

.shelf-row::-webkit-scrollbar {
  display: none;
}

.shelf-row.stacked {
  grid-template-rows: repeat(var(--rows), auto);
  grid-auto-columns: minmax(280px, calc((100% - var(--space-4) * 2) / 3));
  column-gap: var(--space-4);
}

.shelf-row > :deep(*) {
  scroll-snap-align: start;
}
</style>
