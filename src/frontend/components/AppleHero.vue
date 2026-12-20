<template>
  <section class="apple-hero glow-hero glow-open has-shader" :style="heroStyle">
    <ShaderBackground variant="aurora" :tint="tintRgb" :intensity="0.34" />
    <button class="hero-back" type="button" :aria-label="t('common.back')" @click="emit('back')">
      <ArrowLeft :size="18" />
    </button>
    <Cover
      class="hero-cover"
      :src="coverUrl"
      :alt="detail.name"
      :size="232"
      :radius="round ? 'full' : 'lg'"
      :thumb-width="384"
    />
    <div class="hero-info">
      <p class="hero-kicker">{{ kindLabel }}</p>
      <h1 class="hero-title">{{ detail.name }}</h1>
      <p v-if="detail.subtitle" class="hero-sub">{{ detail.subtitle }}</p>
      <p v-if="tracks.length" class="hero-meta">
        <span>{{ t("tracks.count", tracks.length) }}</span>
        <span v-if="totalLength">· {{ totalLength }}</span>
        <span v-if="tier" class="quality" :class="`tier-${tier}`">{{ t(`apple.badge.${tier}`) }}</span>
      </p>
      <div v-if="tracks.length" class="hero-actions">
        <button class="hero-play" type="button" @click="emit('play')">
          <Play :size="18" fill="currentColor" />
          <span>{{ t("apple.playAll") }}</span>
        </button>
        <button v-if="tracks.length > 1" class="hero-shuffle" type="button" @click="emit('shuffle')">
          <Shuffle :size="18" />
          <span>{{ t("apple.shuffle") }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { ArrowLeft, Play, Shuffle } from "@lucide/vue"
import { extractPalette } from "../utils/palette.js"
import { formatTotalDuration } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import ShaderBackground from "./ui/ShaderBackground.vue"

const props = defineProps({
  detail: { type: Object, required: true },
  tracks: { type: Array, default: () => [] },
  kind: { type: String, default: "album" }, // album | playlist | artist
})
const emit = defineEmits(["back", "play", "shuffle"])

const { t } = useI18n()

const round = computed(() => props.kind === "artist")
const kindLabel = computed(() => t(`apple.kind.${props.kind}`))
const coverUrl = computed(() => (props.detail.cover ? `echovault://${props.detail.cover}` : ""))

const totalLength = computed(() => {
  const secs = props.tracks.reduce((n, x) => n + (Number(x.duration) || 0), 0)
  return secs > 0 ? formatTotalDuration(secs) : ""
})

// Best tier on the page: hi-res if any track has it, else lossless if any does.
const tier = computed(() => {
  const all = props.tracks.flatMap((x) => x.audioTraits || [])
  if (all.includes("hi-res-lossless")) return "hires"
  if (all.includes("lossless")) return "lossless"
  return ""
})

const palette = ref(null)
const tintRgb = computed(() => {
  const c = palette.value?.vibrant
  return c ? `${c.r}, ${c.g}, ${c.b}` : ""
})
const heroStyle = computed(() => (tintRgb.value ? { "--hero-tint": tintRgb.value } : {}))

let token = 0
watch(
  () => props.detail.cover,
  async (cover) => {
    const mine = ++token
    const p = cover ? await extractPalette(cover) : null
    if (mine === token) palette.value = p
  },
  { immediate: true }
)
</script>

<style scoped>
.apple-hero {
  --hero-tint: 120, 120, 120;
  --tint: var(--hero-tint);
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: var(--space-5);
  padding: calc(var(--space-8) + var(--space-4)) var(--space-5) var(--space-5);
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  background: linear-gradient(
    to bottom,
    rgba(var(--hero-tint), 0.38),
    rgba(var(--hero-tint), 0.1) 70%,
    transparent
  );
  animation: fade-in var(--dur-slow) var(--ease-out) both;
}

/* No faint grid overlay behind the hero (the shared glow-hero draws one in ::after). */
.apple-hero.glow-hero::after {
  display: none;
}

.hero-back {
  position: absolute;
  top: var(--space-3);
  left: var(--space-5);
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--surface-glass);
  color: var(--text-primary);
  cursor: pointer;
}

.hero-cover {
  flex: none;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 24px 60px rgba(0, 0, 0, 0.55);
  animation: rise-in var(--dur-hero) var(--ease-out) backwards;
}

.hero-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.hero-kicker {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.hero-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 5vw, 4.5rem);
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.hero-sub {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text-primary);
}

.hero-meta {
  margin: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.quality {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.quality.tier-hires {
  color: var(--meter-low);
  border-color: color-mix(in srgb, var(--meter-low) 45%, transparent);
}

.hero-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.hero-play,
.hero-shuffle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 44px;
  padding: 0 var(--space-4);
  border-radius: 999px;
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.hero-play {
  background: var(--accent);
  color: var(--accent-contrast);
}

.hero-shuffle {
  background: var(--surface-3);
  color: var(--text-primary);
}

.hero-play:hover,
.hero-shuffle:hover {
  transform: scale(1.04);
}

.hero-play:active,
.hero-shuffle:active {
  transform: scale(0.97);
}
</style>
