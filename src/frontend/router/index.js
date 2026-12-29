import {
  createRouter,
  createWebHistory,
  createWebHashHistory,
} from "vue-router"
import Home from "../components/HomePage.vue"
import AllSongs from "../components/AllSongs.vue"
import Artists from "../components/Artists.vue"
import Library from "../components/Library.vue"
import AlbumPage from "../components/AlbumPage.vue"
import MediaManagement from "../components/MediaManagement.vue"
import Playlists from "../components/Playlists.vue"
import SearchResults from "../components/SearchResults.vue"
import EnhanceStudio from "../components/EnhanceStudio.vue"
import SettingsPage from "../components/settings/SettingsPage.vue"
import YouTubeView from "../components/YouTubeView.vue"
import SpotifyView from "../components/SpotifyView.vue"
import AppleMusicView from "../components/AppleMusicView.vue"
import SourceView from "../components/SourceView.vue"

const routes = [
  { path: "/", component: Home },
  { path: "/songs", component: AllSongs },
  { path: "/artists", component: Artists },
  { path: "/artists/:id", component: Artists },
  { path: "/library", component: Library },
  { path: "/library/album/:name", component: AlbumPage },
  { path: "/enhance", component: EnhanceStudio },
  { path: "/media", component: MediaManagement },
  { path: "/playlists", component: Playlists },
  { path: "/playlists/:id", component: Playlists },
  { path: "/search", component: SearchResults },
  // loaded only when opened: the map carries the world shapes
  { path: "/insights", component: () => import("../components/insights/MapView.vue") },
  { path: "/stats", component: () => import("../components/insights/StatsView.vue") },
  { path: "/settings", component: SettingsPage },
  { path: "/apple", component: AppleMusicView },
  { path: "/youtube", component: YouTubeView },
  { path: "/spotify", component: SpotifyView },
  { path: "/source/:id", component: SourceView },
]

// Design-system gallery: dev builds only
if (import.meta.env.DEV) {
  routes.push({ path: "/dev/ui", component: () => import("../components/dev/UiGallery.vue") })
}

export default createRouter({
  history: createWebHashHistory(),
  routes,
})
