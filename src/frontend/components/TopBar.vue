<template>
  <header class="top-bar">
    <!-- Window controls row - sits at top. On macOS this stays empty so its
         height reserves space for the native traffic lights. -->
    <div class="window-controls">
      <template v-if="!isMac">
        <button class="win-btn" @click="winMinimize">
          <img :src="Minimize" :style="iconFilter" />
        </button>

        <button class="win-btn" @click="winMaximize">
          <img :src="Maximize" :style="iconFilter" />
        </button>

        <button class="win-btn close-btn" @click="winClose">
          <img :src="X" :style="iconFilter" />
        </button>
      </template>
    </div>

    <!-- Main content row - search and actions below controls -->
    <div class="main-content">
      <div class="history-nav">
        <button
          class="nav-back"
          :disabled="!canBack"
          :aria-label="t('topbar.back')"
          :title="t('topbar.back')"
          @click="router.back()"
        >
          <ChevronLeft :size="20" />
        </button>
        <button
          class="nav-forward"
          :disabled="!canForward"
          :aria-label="t('topbar.forward')"
          :title="t('topbar.forward')"
          @click="router.forward()"
        >
          <ChevronRight :size="20" />
        </button>
      </div>

      <div class="search-bar">
        <img
          :src="Search"
          alt="Search"
          class="search-icon"
          :style="iconFilter"
        />
        <input
          id="global-search-input"
          v-model="localQuery"
          type="text"
          :placeholder="onSettings ? t('settings.search.placeholder') : t('search.placeholder')"
          class="search-input"
          @focus="searchFocused = true"
          @blur="searchFocused = false"
          @input="onInput"
          @keyup.esc="onEscUp"
          @keydown="onCmdKey"
        />
        <kbd v-if="!localQuery && !searchFocused" class="kbd-hint">{{ shortcutHint }}</kbd>
        <button
          v-if="localQuery"
          class="clear-search-btn"
          :title="t('search.clear')"
          @click="clearSearch"
        >
          <img :src="X" :style="iconFilter" />
        </button>
        <CommandMenu
          :open="cmdOpen"
          :items="cmdItems"
          :active="cmdActive"
          :title="menuTitle"
          :empty="menuEmpty"
          @hover="cmdActive = $event"
          @run="runCommand"
        />
      </div>

      <div class="actions">
        <!-- Profile Badge -->
        <div class="profile-badge" :title="profileStore.username || t('settings.profile.title')">
          <img v-if="profileStore.avatarUrl" :src="profileStore.avatarUrl" alt="Avatar" class="profile-avatar-img" />
          <i v-else class="fa-solid fa-circle-user profile-icon"></i>
          <span v-if="profileStore.username" class="profile-name">{{ profileStore.username }}</span>
        </div>

        <!-- Theme Button -->
        <button title="Theme" @click="toggleTheme" class="icon-btn">
          <img
            class="topbar-icon-class"
            :src="isDarkMode ? Light : Dark"
            :style="iconFilter"
            alt="Theme"
          />
        </button>

        <!-- Settings Button -->
        <div class="settings-dropdown-wrapper">
          <button
            title="Settings"
            class="icon-btn"
            data-tour="settings"
            @click="toggleSettingMenuView"
          >
            <img
              class="topbar-icon-class"
              :src="Settings"
              :style="iconFilter"
              alt="Settings"
            />
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { ref, watch, onMounted, computed, onBeforeUnmount } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter, useRoute } from "vue-router"
import {
  ChevronLeft,
  ChevronRight,
  House,
  Music,
  Users,
  Disc3,
  ListMusic,
  Sparkles,
  Cog,
  Palette,
  ListOrdered,
  MicVocal,
  PanelRight,
  Search as SearchIcon,
  SquareChevronRight,
} from "@lucide/vue"
import CommandMenu from "./ui/CommandMenu.vue"
import { searchSettings } from "./settings/settingsSearch.js"
import { useLayoutStore } from "../store/layout.js"
import { debounce } from "../../backend/utils/debounce.js"
import { useSearchStore } from "../store/search.js"
import { useThemeStore } from "../store/theme.js"
import { useProfileStore } from "../store/profile.js"
import { useAppleStore } from "../store/apple.js"

import {
  Dark,
  Light,
  Settings,
  Search,
  Maximize,
  Minimize,
  X,
} from "../assets/icons/icons.js"

const themeStore = useThemeStore()
const profileStore = useProfileStore()
const router = useRouter()
const route = useRoute()

const isMac = window.api.platform === "darwin"
const shortcutHint = isMac ? "⌘ K" : "Ctrl K"
const searchFocused = ref(false)

// Back/forward availability comes from the history state vue-router maintains
// (back/forward hold the neighbouring locations, or null at the ends).
const canBack = ref(false)
const canForward = ref(false)
function syncHistory() {
  const state = window.history.state
  canBack.value = state?.back != null
  canForward.value = state?.forward != null
}
const stopAfterEach = router.afterEach(() => syncHistory())

function onShortcut(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault()
    document.getElementById("global-search-input")?.focus()
  }
}

const showDropdown = ref(false)
const searchStore = useSearchStore()
const localQuery = ref(searchStore.query)

// Command menu: shown under the focused search box while it is empty or the
// query starts with ">". Arrow keys move, Enter runs, Esc closes.
const layout = useLayoutStore()
const cmdActive = ref(0)
const cmdDismissed = ref(false)
const allCommands = computed(() => [
  { id: "home", label: t("command.goHome"), icon: House, run: () => router.push("/") },
  { id: "songs", label: t("command.goSongs"), icon: Music, run: () => router.push("/songs") },
  { id: "artists", label: t("command.goArtists"), icon: Users, run: () => router.push("/artists") },
  { id: "library", label: t("command.goLibrary"), icon: Disc3, run: () => router.push("/library") },
  { id: "playlists", label: t("command.goPlaylists"), icon: ListMusic, run: () => router.push("/playlists") },
  { id: "enhance", label: t("command.goEnhance"), icon: Sparkles, run: () => router.push("/enhance") },
  { id: "settings", label: t("command.goSettings"), icon: Cog, run: () => router.push("/settings") },
  { id: "theme", label: t("command.toggleTheme"), icon: Palette, run: () => themeStore.toggleTheme() },
  { id: "now", label: t("command.toggleNowPlaying"), icon: PanelRight, run: () => layout.togglePanel("now") },
  { id: "queue", label: t("command.toggleQueue"), icon: ListOrdered, run: () => layout.togglePanel("queue") },
  { id: "lyrics", label: t("command.toggleLyrics"), icon: MicVocal, run: () => layout.togglePanel("lyrics") },
])
const cmdMode = computed(() => localQuery.value === "" || localQuery.value.startsWith(">"))
// On the settings page the box searches settings instead of the library.
const onSettings = computed(() => route.path === "/settings")
const cmdOpen = computed(
  () => searchFocused.value && !cmdDismissed.value && (cmdMode.value || onSettings.value || cmdItems.value.length > 0)
)
const menuTitle = computed(() => {
  if (cmdMode.value) return t("command.title")
  return onSettings.value ? t("settings.search.label") : t("search.suggestions")
})
const menuEmpty = computed(() =>
  !cmdMode.value && onSettings.value
    ? t("settings.search.noResults", { query: localQuery.value.trim() })
    : t("command.empty"),
)
const settingCommands = (q) =>
  searchSettings(q, t).map((e) => ({
    id: `setting-${e.anchor}`,
    label: e.label,
    hint: e.tabLabel,
    icon: Cog,
    run: () => router.push({ path: "/settings", query: { tab: e.tab, ...(e.view && { view: e.view }), focus: e.anchor } }),
  }))
// A query typed for one kind of search means nothing to the other.
watch(onSettings, () => clearSearch())

// With Apple Music connected, the same menu offers its type-ahead terms.
const appleStore = useAppleStore()
const suggestions = ref([])
let suggestTimer = null
let suggestSeq = 0
function dropSuggestions() {
  clearTimeout(suggestTimer)
  suggestSeq++
  // a new empty array would reset the menu's highlight on every keystroke
  if (suggestions.value.length) suggestions.value = []
}
// Fired by typing only, so picking a term does not reopen the menu.
function onInput() {
  clearTimeout(suggestTimer)
  const q = localQuery.value.trim()
  // Apple Music's when signed in there, otherwise YouTube Music's
  const from = appleStore.signedIn
    ? (text) => window.api.apple.getSuggestions(text)
    : window.api.youtube?.suggest && (async (text) => (await window.api.youtube.suggest(text)).data)
  if (onSettings.value || !from || q.length < 2 || q.startsWith(">")) return dropSuggestions()
  suggestTimer = setTimeout(async () => {
    const mine = ++suggestSeq
    try {
      const terms = await from(q)
      if (mine === suggestSeq) suggestions.value = (terms || []).slice(0, 7)
    } catch (err) {
      if (mine === suggestSeq) suggestions.value = []
      window.api?.warn?.(`search :: suggestions failed: ${err?.message || err}`)
    }
  }, 180)
}
function submitSearch(term) {
  dropSuggestions()
  localQuery.value = term
  searchStore.setQuery(term.trim())
  if (term.trim() && route.path !== "/search") router.push("/search")
}

watch(suggestions, () => (cmdActive.value = -1)) // the old index points at another term

// An empty box offers only the way into the commands; ">" lists them.
const showCommands = computed(() => ({
  id: "commands",
  label: t("command.title"),
  hint: ">",
  icon: SquareChevronRight,
  keepOpen: true,
  run: () => (localQuery.value = ">"),
}))

const cmdItems = computed(() => {
  if (localQuery.value === "") return [showCommands.value]
  if (!cmdMode.value) {
    if (onSettings.value) return settingCommands(localQuery.value)
    return suggestions.value.map((term) => ({ id: term, label: term, icon: SearchIcon, run: () => submitSearch(term) }))
  }
  const q = localQuery.value.replace(/^>\s*/, "").trim().toLowerCase()
  return [...allCommands.value.filter((c) => c.label.toLowerCase().includes(q)), ...settingCommands(q)]
})
watch([localQuery, searchFocused], () => {
  cmdActive.value = cmdMode.value || onSettings.value ? 0 : -1 // no suggestion is preselected
  cmdDismissed.value = false
})
function runCommand(cmd) {
  cmd.run()
  if (cmd.keepOpen) return
  if (!cmdMode.value && !onSettings.value) return // a suggestion: the text stays in the box
  localQuery.value = ""
  cmdDismissed.value = true
  document.getElementById("global-search-input")?.blur()
}
let escClosedSuggestions = false
function onCmdKey(e) {
  if (e.isComposing) return // Enter and arrows belong to the input method
  if (e.key === "Enter" && !cmdMode.value && !onSettings.value && (!cmdOpen.value || cmdActive.value < 0)) {
    if (appleStore.signedIn || window.api.youtube) submitSearch(localQuery.value)
    return
  }
  if (!cmdOpen.value) return
  const n = cmdItems.value.length
  if (e.key === "ArrowDown" && n) {
    e.preventDefault()
    cmdActive.value = (cmdActive.value + 1) % n
  } else if (e.key === "ArrowUp" && n) {
    e.preventDefault()
    cmdActive.value = cmdActive.value <= 0 ? n - 1 : cmdActive.value - 1
  } else if (e.key === "Enter" && n) {
    e.preventDefault()
    runCommand(cmdItems.value[cmdActive.value])
  } else if (e.key === "Escape") {
    escClosedSuggestions = !cmdMode.value && !onSettings.value
    cmdDismissed.value = true
  }
}
// Escape clears the box, except when it was only closing the suggestions.
function onEscUp() {
  if (escClosedSuggestions) escClosedSuggestions = false
  else clearSearch()
}

// Localize
const { locale, t } = useI18n()
const currentLocale = ref(localStorage.getItem("locale") || "en")

// search debounce
const updateSearch = debounce((val) => {
  const trimmed = val.trim()
  // settings queries and ">" commands stay out of the library search
  if (onSettings.value || trimmed.startsWith(">")) return
  searchStore.setQuery(trimmed)
  if (trimmed && route.path !== "/search") {
    router.push("/search")
  }
}, 400)
watch(localQuery, (val) => updateSearch(val))

function clearSearch() {
  dropSuggestions()
  localQuery.value = ""
  searchStore.setQuery("")
}

// language helpers (unchanged)
const setLanguage = (lang) => {
  locale.value = lang
  currentLocale.value = lang
  localStorage.setItem("locale", lang)
}
const toggleLanguage = () => {
  const newLang = currentLocale.value === "en" ? "ja" : "en"
  setLanguage(newLang)
}

// THEME: expose computed for UI
const isDarkMode = computed(() => themeStore.theme === "dark")
const toggleTheme = (event) => themeStore.toggleTheme(event)

// iconFilter now depends on computed isDarkMode
const iconFilter = computed(() => ({
  filter: isDarkMode.value
    ? "invert(100%) brightness(200%)"
    : "invert(0%) brightness(0%)",
}))

// Dropdown outside click handling unchanged
const handleClickOutside = (e) => {
  const dropdown = document.querySelector(".settings-dropdown-wrapper")
  if (dropdown && !dropdown.contains(e.target)) {
    showDropdown.value = false
  }
}

// window controls (keep as-is)
const winMinimize = () => window.api.minimize()
const winMaximize = async () => {
  // small fix: isMax should be a ref if you plan to use it in template
  const isMax = await window.api.isMaximized()
  window.api.maximize()
}
const winClose = () => window.api.close()

onMounted(() => {
  // language
  const savedLang = localStorage.getItem("locale")
  if (savedLang) setLanguage(savedLang)

  document.addEventListener("click", handleClickOutside)
  document.addEventListener("keydown", onShortcut)
  syncHistory()
  appleStore.fetchStatus().catch((err) => window.api?.warn?.(`search :: apple status failed: ${err?.message || err}`))
})
onBeforeUnmount(() => {
  document.removeEventListener("click", handleClickOutside)
  document.removeEventListener("keydown", onShortcut)
  stopAfterEach()
  dropSuggestions()
})

const toggleSettingMenuView = () => {
  router.push("/settings")
}
</script>

<style scoped>
/* Top bar – header layout with window controls on top, search and actions below */

/* Main container - flexible column layout */
.top-bar {
  background: transparent;
  color: var(--text-color);
  display: flex;
  flex-direction: column;
  -webkit-app-region: drag; /* make whole topbar draggable */
}

/* Window controls - positioned at top right like native apps */
.window-controls {
  display: flex;
  gap: 0;
  margin-left: auto;
  -webkit-app-region: no-drag;
  height: 32px;
}

.win-btn {
  width: 46px;
  height: 32px;
  border: none;
  background: transparent;
  padding: 0;
  cursor: pointer;
  transition: background 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.win-btn img {
  width: 15px;
  height: 15px;
}

.win-btn:hover {
  background: var(--search-bar-color);
}

.close-btn:hover {
  background: #e81123 !important;
}

/* Main content row - contains search bar and action buttons */
.main-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 1rem 0.75rem 1rem;
  -webkit-app-region: no-drag;
}

/* Search bar */
.history-nav {
  display: flex;
  gap: var(--space-1);
  margin-right: var(--space-3);
}

.history-nav button {
  display: flex;
  padding: 6px;
  border-radius: var(--radius-full);
  background: var(--surface-2);
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.history-nav button:hover:not(:disabled) {
  background: var(--surface-3);
}

.history-nav button:active:not(:disabled) {
  transform: scale(0.92);
}

.history-nav button:disabled {
  opacity: 0.35;
  cursor: default;
}

.search-bar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  background-color: var(--surface-2);
  color: var(--text-primary);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  padding: 0.5rem 1rem;
  flex: 1;
  max-width: 520px;
  box-shadow: var(--shadow-raised);
  transition: border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.search-bar:focus-within {
  border-color: var(--border-strong);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.kbd-hint {
  font-family: var(--font-mono);
  font-size: 0.68rem;
  color: var(--text-tertiary);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  padding: 1px 6px;
  white-space: nowrap;
}

.search-icon {
  width: 16px;
  height: 16px;
  filter: invert(100%) brightness(200%);
  margin-right: 0.5rem;
}

.search-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text-color);
  font-size: 0.9rem;
}

.search-input::placeholder {
  color: var(--muted-text);
}

.clear-search-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 2px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
}

.clear-search-btn:hover {
  opacity: 1;
}

.clear-search-btn img {
  width: 12px;
  height: 12px;
}

/* Action buttons group - positioned on the right */
.actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-left: 1rem;
}

.profile-badge {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--text-color);
  -webkit-app-region: no-drag;
}

.profile-icon {
  font-size: 1.4rem;
  color: var(--accent);
}

.profile-avatar-img {
  width: 1.4rem;
  height: 1.4rem;
  border-radius: 50%;
  object-fit: cover;
}

.profile-name {
  font-size: 0.85rem;
  font-weight: 600;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Icon buttons */
.icon-btn {
  background: transparent;
  border: none;
  border-radius: 8px;
  padding: 8px;
  cursor: pointer;
  justify-content: center;
  transition:
    background-color 0.2s ease,
    transform 0.1s ease;
  -webkit-app-region: no-drag;
}

.icon-btn:hover {
  background-color: var(--accent-soft);
  transform: scale(1.05);
}

.topbar-icon-class {
  width: 18px;
  height: 18px;
  filter: invert(100%) brightness(200%);
}

/* Color theme options */
.color-options {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.color-circle {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  cursor: pointer;
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.color-circle:hover {
  transform: scale(1.1);
  box-shadow: none;
}

.color-circle.active {
  box-shadow:
    0 0 0 3px var(--border-color),
    0 0 0 5px var(--accent);
  transform: scale(1.1);
}

.color-circle svg {
  pointer-events: none;
}
</style>
