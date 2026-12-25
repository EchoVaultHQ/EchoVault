<template>
  <section class="detail-header" :style="tint ? { '--hero-tint': tint } : {}">
    <slot name="art" />
    <div class="detail-info">
      <p v-if="kicker || $slots.kicker" class="detail-kicker"><slot name="kicker">{{ kicker }}</slot></p>
      <h1 class="detail-title" :class="titleClass" :title="title">
        <slot name="title-prefix" />{{ title }}
      </h1>
      <p v-if="subtitle" class="detail-sub" :class="subtitleClass">{{ subtitle }}</p>
      <p v-if="$slots.meta" class="detail-meta" :class="metaClass"><slot name="meta" /></p>
      <div v-if="$slots.actions" class="detail-actions hero-actions"><slot name="actions" /></div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import { extractPalette } from "../../utils/palette.js"

const props = defineProps({
  title: { type: String, default: "" },
  titleClass: { type: String, default: "" },
  kicker: { type: String, default: "" },
  subtitle: { type: String, default: "" },
  cover: { type: String, default: "" }, // cover path the tint is taken from
  subtitleClass: { type: String, default: "" },
  metaClass: { type: String, default: "" },
})

const palette = ref(null)
const tint = computed(() => {
  const c = palette.value?.vibrant
  return c ? `${c.r}, ${c.g}, ${c.b}` : ""
})

let token = 0
watch(
  () => props.cover,
  async (cover) => {
    const mine = ++token
    const p = cover ? await extractPalette(cover) : null
    if (mine === token) palette.value = p
  },
  { immediate: true }
)
</script>

<style scoped>
.detail-header {
  --hero-tint: 120, 120, 120;
  position: relative;
  z-index: 6; /* its menus must paint over the sticky list headers below */
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-5);
  margin: 0 calc(var(--space-5) * -1);
  padding: var(--space-5);
  background: linear-gradient(to bottom, rgba(var(--hero-tint), 0.38), rgba(var(--hero-tint), 0.1) 70%, transparent);
  animation: fade-in var(--dur-slow) var(--ease-out) both;
}

/* bleed to the card's top edge only when nothing (e.g. a back link) sits above */
.detail-header:first-child {
  margin-top: calc(var(--space-5) * -1);
}

:slotted(*:not(.detail-info)) {
  flex: none;
}

:slotted(.cover),
:slotted(.hero-cover) {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 24px 60px rgba(0, 0, 0, 0.55);
}

.detail-info {
  display: flex;
  flex: 1 1 320px;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.detail-kicker,
.detail-sub,
.detail-meta,
.detail-title {
  margin: 0;
}

.detail-kicker {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.detail-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
  padding-bottom: 0.08em; /* room for descenders inside the clamp */
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 5vw, 4.5rem);
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.detail-sub {
  font-size: var(--font-size-lg);
  font-weight: 600;
  color: var(--text-primary);
}

.detail-meta {
  font-family: var(--font-mono);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
</style>
