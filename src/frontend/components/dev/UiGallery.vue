<template>
  <div class="gallery">
    <header class="gallery-head">
      <h1 class="t-display-xl">Design system</h1>
      <p class="t-caption">Dev-only gallery (not user-facing, so strings are not localized).</p>
      <div class="theme-row">
        <button
          v-for="t in THEMES"
          :key="t.id"
          class="theme-switch"
          :class="{ active: themeStore.themeId === t.id }"
          :data-theme-id="t.id"
          @click="themeStore.setTheme(t.id)"
        >
          {{ t.id }}
        </button>
      </div>
    </header>

    <section>
      <h2 class="t-title">Typography</h2>
      <p class="t-display-lg">Instrument Serif display</p>
      <p class="t-body">Geist Sans body copy for the interface.</p>
      <p class="t-mono">00:03:27 · 24-bit / 96 kHz · FLAC</p>
    </section>

    <section>
      <h2 class="t-title">Buttons</h2>
      <div class="row">
        <BaseButton variant="primary">Primary</BaseButton>
        <BaseButton>Secondary</BaseButton>
        <BaseButton variant="ghost">Ghost</BaseButton>
        <BaseButton variant="danger">Danger</BaseButton>
        <BaseButton variant="primary" loading>Loading</BaseButton>
        <BaseButton disabled>Disabled</BaseButton>
        <IconButton label="Shuffle" :active="shuffle" @click="shuffle = !shuffle">♪</IconButton>
      </div>
    </section>

    <section>
      <h2 class="t-title">Chips and badges</h2>
      <div class="row">
        <Chip v-for="c in ['All', 'Albums', 'Artists']" :key="c" :selected="chip === c" @click="chip = c">{{ c }}</Chip>
        <FormatBadge :track="{ file_path: 'a.flac', bitDepth: 24, sampleRate: 96000 }" />
        <FormatBadge :track="{ file_path: 'a.flac', bitDepth: 16, sampleRate: 44100 }" />
        <FormatBadge :track="{ file_path: 'a.mp3', file_size: 9600000, duration: 240 }" />
      </div>
    </section>

    <section>
      <h2 class="t-title">Cover, skeleton, slider, meter</h2>
      <div class="row">
        <Cover :size="96" radius="lg" alt="Sample cover" />
        <Skeleton width="160px" height="14px" />
        <div class="slider-demo"><Slider v-model="sliderValue" aria-label="Demo slider" /></div>
        <Meter :active="meterOn" />
        <BaseButton size="sm" @click="meterOn = !meterOn">{{ meterOn ? "Pause" : "Play" }} meter</BaseButton>
      </div>
    </section>

    <section>
      <h2 class="t-title">Tabs, popover, empty state</h2>
      <div class="row">
        <Tabs v-model="tab" :items="tabs" />
        <BaseButton ref="anchorBtn" @click="popOpen = !popOpen">Popover</BaseButton>
        <Popover v-model:open="popOpen" :anchor="anchorEl">FLAC · 24-bit / 96 kHz</Popover>
        <Select v-model="sortChoice" :options="sortOptions" aria-label="Sort" />
        <Select v-model="sortChoice" :options="sortOptions" aria-label="Sort (pill)" pill />
      </div>
      <EmptyState title="Nothing playing" description="Pick an album to start listening.">
        <template #actions><BaseButton variant="primary">Browse library</BaseButton></template>
      </EmptyState>
    </section>
    <section class="gallery-section">
      <SectionHeader title="Headers, sizes and dialog">
        <template #actions><BaseButton size="sm" @click="dialogOpen = true">Open dialog</BaseButton></template>
      </SectionHeader>
      <BaseButton size="sm">sm</BaseButton> <BaseButton size="md">md</BaseButton> <BaseButton size="lg">lg</BaseButton>
      <DetailHeader title="Detail header" kicker="Album" subtitle="Artist">
        <template #meta>12 tracks · 48m</template>
        <template #actions><BaseButton variant="primary" size="lg">Play</BaseButton></template>
      </DetailHeader>
      <Dialog v-if="dialogOpen" title="Dialog" @close="dialogOpen = false">
        <template #actions><BaseButton variant="primary" @click="dialogOpen = false">Done</BaseButton></template>
      </Dialog>
    </section>
  </div>
</template>

<script setup>
import SectionHeader from "../ui/SectionHeader.vue"
import DetailHeader from "../ui/DetailHeader.vue"
import Dialog from "../ui/Dialog.vue"
import { computed, ref } from "vue"
import { THEMES } from "../../utils/themes.js"
import { useThemeStore } from "../../store/theme.js"
import BaseButton from "../ui/BaseButton.vue"
import IconButton from "../ui/IconButton.vue"
import Chip from "../ui/Chip.vue"
import FormatBadge from "../ui/FormatBadge.vue"
import Cover from "../ui/Cover.vue"
import Skeleton from "../ui/Skeleton.vue"
import Slider from "../ui/Slider.vue"
import Meter from "../ui/Meter.vue"
import Tabs from "../ui/Tabs.vue"
import Popover from "../ui/Popover.vue"
import Select from "../ui/Select.vue"
import EmptyState from "../ui/EmptyState.vue"

const dialogOpen = ref(false)
const themeStore = useThemeStore()
const shuffle = ref(false)
const chip = ref("All")
const sliderValue = ref(0.4)
const meterOn = ref(true)
const sortChoice = ref("name")
const sortOptions = [
  { value: "name", label: "Name" },
  { value: "tracks", label: "Most tracks" },
  { value: "recent", label: "Recently added" },
]
const tab = ref("now")
const tabs = [
  { id: "now", label: "Now Playing" },
  { id: "queue", label: "Queue" },
  { id: "lyrics", label: "Lyrics" },
]
const popOpen = ref(false)
const anchorBtn = ref(null)
const anchorEl = computed(() => anchorBtn.value?.$el ?? null)
</script>

<style scoped>
.gallery {
  padding: var(--space-6);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.gallery section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.theme-row {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.theme-switch {
  padding: 6px 14px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border-strong);
  text-transform: capitalize;
  cursor: pointer;
}

.theme-switch.active {
  background: var(--accent);
  color: var(--accent-contrast);
  border-color: transparent;
}

.slider-demo {
  width: 240px;
}
</style>
