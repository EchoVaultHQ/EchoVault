<template>
  <section class="map-view" :aria-label="t('nav.map')">
    <component
      :is="dimension === '2d' ? FlatMap : Globe"
      ref="mapRef"
      :counts="counts"
      :playing="playingCountry"
      v-bind="dimension === '3d' ? { view: globeView } : {}"
      @select="openCountry"
      @hover="hover = $event"
    />

    <div class="header" role="status">
      <template v-if="playingCountry">
        <p>{{ t("insights.listeningFrom") }}</p>
        <h2>{{ flag(playingCountry) }} {{ countryName(playingCountry) }}</h2>
        <small v-if="listening">{{ t("insights.fromArtists", { tracks: listening.tracks, artists: listening.artists }) }}</small>
        <small v-else>{{ player.currentTrack?.title }} — {{ nowPlaying.name }}</small>
      </template>
      <small v-else-if="nowPlaying && status.lookupEnabled">
        {{ t(nowPlaying.checked ? "insights.unplacedArtist" : "insights.placingArtist", { name: nowPlaying.name }) }}
      </small>
      <template v-if="looking">
        <small>{{ t("insights.mapping") }}</small>
        <progress :value="status.checked" :max="status.artists" :aria-label="t('insights.mapping')" />
      </template>
    </div>

    <div v-if="failed" class="card" role="alert">
      <p>{{ t("insights.loadFailed") }}</p>
      <button type="button" class="cta" @click="load">{{ t("insights.retry") }}</button>
    </div>
    <div v-else-if="loaded && !codes.length && !status.lookupEnabled" class="card">
      <h2>{{ t("insights.welcomeTitle") }}</h2>
      <p>{{ t("insights.welcomeText") }}</p>
      <button type="button" class="cta" @click="enableLookup">{{ t("insights.optInAction") }}</button>
      <small>{{ t("insights.optIn") }}</small>
    </div>
    <p v-else-if="loaded && !codes.length && !looking && !playingCountry" class="card">{{ t("insights.unplaced") }}</p>

    <div v-if="tip" class="tip" :style="{ left: `${tip.x + 12}px`, top: `${tip.y + 12}px` }">
      <strong>{{ flag(tip.code) }} {{ countryName(tip.code) }}</strong>
      <template v-if="tip.artists.length">
        <span>
          {{ t("insights.including", tip.artists.length) }}
          <em>{{ tip.artists.slice(0, 3).join(", ") }}</em>
        </span>
        <div v-if="tip.covers.length" class="covers">
          <Cover v-for="cover in tip.covers" :key="cover" :src="cover" :size="30" :thumb-width="64" radius="sm" />
        </div>
      </template>
      <span v-else>{{ t("insights.noSongs") }}</span>
    </div>

    <div class="options">
      <div class="segmented" role="group" :aria-label="t('insights.mapType')">
        <button v-for="d in ['2d', '3d']" :key="d" type="button" :aria-pressed="dimension === d" @click="setDimension(d)">
          {{ d.toUpperCase() }}
        </button>
      </div>
      <div v-if="dimension === '3d'" class="segmented" role="group" :aria-label="t('insights.globeStyle')">
        <button v-for="v in ['mesh', 'satellite']" :key="v" type="button" :aria-pressed="globeView === v" @click="globeView = v">
          {{ t(`insights.${v}`) }}
        </button>
      </div>
      <button type="button" class="control" :aria-label="t('insights.zoomIn')" @click="mapRef?.zoomIn()">
        <ZoomIn :size="16" aria-hidden="true" />
      </button>
      <button type="button" class="control" :aria-label="t('insights.zoomOut')" @click="mapRef?.zoomOut()">
        <ZoomOut :size="16" aria-hidden="true" />
      </button>
      <span class="spacer" />
      <div v-if="codes.length" class="legend">
        <!-- with one value there is no scale to draw -->
        <template v-if="range.min !== range.max">
          <span>{{ range.min }}</span>
          <span class="gradient" />
        </template>
        <span>{{ t("insights.trackCount", range.max) }}</span>
      </div>
    </div>

    <SongList
      v-if="opened"
      :key="opened"
      :title="`${flag(opened)} ${countryName(opened)}`"
      :tracks="groups.get(opened) ?? []"
      source="map"
      @close="router.back()"
    />

    <!-- the map is drawn on a canvas: the same countries, for keyboard and screen readers -->
    <ul class="keyboard-list" :aria-label="t('insights.countryList')">
      <li v-for="code in codes" :key="code">
        <button type="button" @click="openCountry(code)">
          {{ countryName(code) }} · {{ t("insights.trackCount", counts[code]) }}
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { ZoomIn, ZoomOut } from "@lucide/vue"
import Cover from "../ui/Cover.vue"
import FlatMap from "./FlatMap.vue"
import SongList from "./SongList.vue"
import { coverSrc } from "../../utils/sourcePath.js"
import { albumKey, artistsOf, byCountry } from "./library.js"
import { useLibrary } from "./useLibrary.js"

// three.js is only loaded once the globe is asked for
const Globe = defineAsyncComponent(() => import("./Globe.vue"))

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { player, tracks, status, loaded, failed, load, nowPlaying, playingCountry } = useLibrary()

const dimension = ref("2d")
const globeView = ref("mesh")
const mapRef = ref(null)
const hover = ref(null)

const groups = computed(() => byCountry(tracks.value, status.value.countries))
const counts = computed(() => Object.fromEntries([...groups.value].map(([code, list]) => [code, list.length])))
const codes = computed(() => Object.keys(counts.value).sort((a, b) => counts.value[b] - counts.value[a]))
const range = computed(() => {
  const values = Object.values(counts.value)
  return { min: Math.min(...values), max: Math.max(...values) }
})
const looking = computed(() => status.value.lookupEnabled && status.value.checked < status.value.artists)
const listening = computed(() => {
  const list = player.queueSource === "map" && groups.value.get(playingCountry.value)
  return list ? { tracks: list.length, artists: artistsOf(list).length } : null
})
const tip = computed(() => {
  if (!hover.value) return null
  const list = groups.value.get(hover.value.code) ?? []
  const albums = new Map(list.filter((s) => s.cover).map((s) => [albumKey(s), coverSrc(s.cover)]))
  return { ...hover.value, artists: artistsOf(list), covers: [...new Set(albums.values())].slice(0, 5) }
})

const regionNames = computed(() => new Intl.DisplayNames([locale.value], { type: "region" }))
const countryName = (code) => {
  try {
    return regionNames.value.of(code) || code
  } catch {
    return code
  }
}
const flag = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)))

// in the URL, so the app's Back button closes the list too
const opened = computed(() => (typeof route.query.country === "string" ? route.query.country : null))
function openCountry(code) {
  if (!groups.value.has(code)) return
  hover.value = null
  router.push({ path: route.path, query: { country: code } })
}
function setDimension(value) {
  hover.value = null
  dimension.value = value
}
async function enableLookup() {
  await window.api.analytics.setLookup(true)
  await load()
}
</script>

<style scoped>
.map-view {
  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  user-select: none;
}
.header {
  position: absolute;
  inset: 24px 0 auto;
  display: grid;
  justify-items: center;
  pointer-events: none;
  text-shadow: 0 0 6px var(--surface-1), 0 0 12px var(--surface-1);
}
.header h2,
.header p {
  margin: 0;
}
.header p,
.header small {
  color: var(--text-secondary);
}
.header progress {
  width: 300px;
  margin-top: 8px;
  accent-color: var(--accent);
}
.card {
  position: absolute;
  inset: 0;
  margin: auto;
  width: fit-content;
  height: fit-content;
  max-width: 500px;
  display: grid;
  justify-items: center;
  gap: 16px;
  padding: 32px;
  border: 1px solid var(--surface-3);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-2) 92%, transparent);
  text-align: center;
}
.card h2,
.card p {
  margin: 0;
}
.card small {
  max-width: 280px;
  color: var(--text-secondary);
}
.cta {
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-contrast);
  padding: 8px 16px;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.tip {
  position: fixed;
  z-index: var(--z-tooltip, 100);
  display: grid;
  gap: 4px;
  max-width: 230px;
  padding: 8px 14px;
  border: 1px solid var(--surface-3);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  pointer-events: none;
  font-size: 13px;
}
.tip span {
  color: var(--text-secondary);
  font-size: 12px;
}
.covers {
  display: flex;
  gap: 5px;
  margin: 6px 0 2px;
}
.options {
  position: absolute;
  inset: auto 0 15px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 15px;
}
.spacer {
  flex: 1;
}
.segmented,
.control {
  display: flex;
  border: 1px solid var(--surface-3);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--surface-2) 85%, transparent);
}
.segmented button,
.control {
  padding: 7px 12px;
  color: var(--text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.segmented button {
  border: 0;
  border-radius: var(--radius-md);
  background: none;
}
.segmented button[aria-pressed="true"] {
  background: var(--surface-3);
  color: var(--text-primary);
}
.control:hover,
.segmented button:hover {
  color: var(--text-primary);
}
.legend {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.gradient {
  width: 100px;
  height: 8px;
  border-radius: 4px;
  background: linear-gradient(to right, color-mix(in srgb, var(--accent) 30%, var(--surface-2)), var(--accent));
}
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
/* off screen until something in it has keyboard focus */
.keyboard-list {
  position: absolute;
  top: 8px;
  left: 8px;
  max-height: calc(100% - 80px);
  overflow: auto;
  margin: 0;
  padding: 8px;
  list-style: none;
  background: var(--surface-2);
  border-radius: var(--radius-md);
  clip-path: inset(50%);
}
.keyboard-list:focus-within {
  clip-path: none;
}
.keyboard-list button {
  border: 0;
  background: none;
  color: var(--text-primary);
  padding: 4px 8px;
  font: inherit;
  cursor: pointer;
}
</style>
