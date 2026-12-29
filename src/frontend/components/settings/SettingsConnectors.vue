<template>
  <SettingsSection :title="t('settings.connectors.title')" :description="t('settings.connectors.description')">
    <!-- one integration, opened from its tile -->
    <template v-if="open">
      <component :is="open.view" v-bind="open.props" />
    </template>

    <template v-else>
      <SettingCard v-for="group in groups" :key="group.id" :title="group.title">
        <ul class="tiles">
          <li v-for="item in group.items" :key="item.id">
            <button :id="`connector-${item.id}`" :data-view="item.id" type="button" class="tile" :class="{ on: item.on }" @click="show(item.id)">
              <!-- a service shows its own logo, in its colour once connected -->
              <BrandMark v-if="item.brand" :type="item.brand" :on="item.on" :size="22" />
              <component :is="item.icon" v-else :size="20" class="mark" aria-hidden="true" />
              <span class="tile-text">
                <span class="tile-name">{{ item.name }}</span>
                <span class="tile-status">{{ item.status }}</span>
              </span>
              <ChevronRight :size="16" class="chevron" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </SettingCard>

      <SettingCard
        id="setting-lyrics"
        :title="t('settings.connectors.lyrics.title')"
        :description="t('settings.connectors.lyrics.description')"
      >
        <template #actions>
          <span class="switch-slot">
            <span id="lyrics-label" class="sr-only">{{ t("settings.connectors.lyrics.toggle") }}</span>
            <ToggleSwitch labelledby="lyrics-label" :modelValue="fetchLyricsOnline" @update:modelValue="toggleLyrics" />
          </span>
        </template>
      </SettingCard>

      <SettingCard
        id="setting-motion-art"
        :title="t('settings.connectors.motionArt.title')"
        :description="t('settings.connectors.motionArt.description')"
      >
        <template #actions>
          <span class="switch-slot">
            <span id="motion-art-label" class="sr-only">{{ t("settings.connectors.motionArt.toggle") }}</span>
            <ToggleSwitch labelledby="motion-art-label" :modelValue="motionArt" @update:modelValue="toggleMotionArt" />
          </span>
        </template>
      </SettingCard>
    </template>
  </SettingsSection>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { ChevronRight, Terminal } from "@lucide/vue"
import BrandMark from "../ui/BrandMark.vue"
import { useLastfmStore } from "../../store/lastfm.js"
import { useAppleStore } from "../../store/apple.js"
import { isOnlineLyricsEnabled, setOnlineLyricsEnabled } from "../../utils/lyricsOnline.js"
import { isMotionArtEnabled, setMotionArtEnabled } from "../../utils/motionArtPref.js"
import SettingsSection from "../ui/SettingsSection.vue"
import SettingCard from "../ui/SettingCard.vue"
import ToggleSwitch from "../ui/ToggleSwitch.vue"
import { useSubView } from "./useSubView.js"
import LastfmCard from "./LastfmCard.vue"
import AppleMusicCard from "./AppleMusicCard.vue"
import CliCard from "./CliCard.vue"
import YouTubeCard from "./YouTubeCard.vue"
import SpotifyCard from "./SpotifyCard.vue"
import { useYouTubeAccount } from "../../utils/useYouTubeAccount.js"
import ServerCard from "./ServerCard.vue"
import { useSourcesStore } from "../../store/sources.js"

const { t } = useI18n()
const { view, show } = useSubView()
const lastfm = useLastfmStore()
const apple = useAppleStore()
const cli = ref(null)
const youtube = useYouTubeAccount()
const sourcesStore = useSourcesStore()
// null until the helper is found; no tile without it
const spotify = ref(null)

function serverTile(type) {
  const server = sourcesStore.servers.find((s) => s.type === type)
  return {
    id: type,
    name: t(`settings.connectors.${type}.title`),
    brand: type,
    view: ServerCard,
    props: { type },
    on: Boolean(server) && server.status !== "signed-out",
    status: !server
      ? t("settings.connectors.notConnected")
      : server.status === "signed-out"
        ? t("settings.connectors.server.signInAgain")
        : server.status === "offline"
          ? t("sources.offline")
          : server.status === "syncing"
            ? t("sources.syncing")
            : t("settings.connectors.server.connectedAs", { username: server.username }),
  }
}

async function loadSpotify() {
  try {
    if (await window.api.spotify?.available()) {
      spotify.value = { signedIn: Boolean((await window.api.spotify.call("status")).data?.signedIn) }
    }
  } catch (err) {
    window.api?.warn?.(`connectors :: spotify status failed: ${err?.message || err}`)
  }
}

// signing in or out happens on the card, so read it again on the way back
watch(view, (now) => !now && loadSpotify())

onMounted(async () => {
  lastfm.fetchStatus()
  youtube.refresh()
  loadSpotify()
  sourcesStore.load().catch((err) => window.api?.warn?.(`connectors :: server list failed: ${err?.message || err}`))
  apple.fetchStatus().catch((err) => window.api?.warn?.(`connectors :: apple status failed: ${err?.message || err}`))
  try {
    cli.value = await window.api.cli.status()
  } catch (err) {
    window.api?.warn?.(`connectors :: cli status failed: ${err?.message || err}`)
  }
})

const lastfmStatus = computed(() => {
  if (!lastfm.connected) return t("settings.connectors.notConnected")
  const who = t("settings.connectors.lastfm.connectedAs", { username: lastfm.username })
  return lastfm.scrobblingEnabled ? who : `${who} · ${t("settings.connectors.scrobblingOff")}`
})

// A new integration is one entry here (plus its view).
const groups = computed(() => [
  {
    id: "servers",
    title: t("settings.connectors.servers"),
    items: [serverTile("jellyfin"), serverTile("navidrome")],
  },
  {
    id: "services",
    title: t("settings.connectors.services"),
    items: [
      { id: "lastfm", name: "Last.fm", brand: "lastfm", view: LastfmCard, on: lastfm.connected, status: lastfmStatus.value },
      {
        id: "apple",
        name: "Apple Music",
        brand: "apple",
        view: AppleMusicCard,
        on: apple.signedIn,
        status: apple.signedIn
          ? t("settings.connectors.apple.connected", { storefront: (apple.storefront || "us").toUpperCase() })
          : t("settings.connectors.notConnected"),
      },
      {
        id: "youtube",
        name: "YouTube Music",
        brand: "youtube",
        view: YouTubeCard,
        on: youtube.signedIn.value,
        status: t(youtube.signedIn.value ? "settings.connectors.youtube.signedInStatus" : "settings.connectors.youtube.guestStatus"),
      },
      ...(spotify.value
        ? [{
            id: "spotify",
            name: "Spotify",
            brand: "spotify",
            view: SpotifyCard,
            on: spotify.value.signedIn,
            status: t(spotify.value.signedIn ? "settings.connectors.youtube.signedInStatus" : "settings.connectors.notConnected"),
          }]
        : []),
    ],
  },
  {
    id: "tools",
    title: t("settings.connectors.tools"),
    items: [
      {
        id: "cli",
        name: t("settings.connectors.cli.title"),
        icon: Terminal,
        view: CliCard,
        on: Boolean(cli.value?.installed),
        status: cli.value?.installed
          ? t("settings.connectors.cli.installed", { version: cli.value.version })
          : t("settings.connectors.notInstalled"),
      },
    ],
  },
])

const open = computed(() => groups.value.flatMap((g) => g.items).find((i) => i.id === view.value))

const fetchLyricsOnline = ref(isOnlineLyricsEnabled())
function toggleLyrics(val) {
  fetchLyricsOnline.value = val
  setOnlineLyricsEnabled(val)
}

const motionArt = ref(isMotionArtEnabled())
function toggleMotionArt(val) {
  motionArt.value = val
  setMotionArtEnabled(val)
}
</script>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.switch-slot {
  display: inline-flex;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.tile {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  height: 100%;
  min-height: 64px;
  padding: var(--space-3) var(--space-4);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

/* solid once it is set up, dashed while it is not */
.tile.on {
  border-style: solid;
  border-color: var(--border-subtle);
  background: var(--surface-2);
}

.tile:hover {
  background: var(--surface-3);
}

.tile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.mark {
  flex: none;
  color: var(--text-secondary);
}

.tile.on .mark {
  color: var(--accent);
}

.tile-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.tile-name {
  font-size: var(--font-size-sm);
  font-weight: 600;
}

.tile-status {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.chevron {
  flex: none;
  color: var(--text-tertiary);
}
</style>
