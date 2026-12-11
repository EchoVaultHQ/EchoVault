import { normalizeThemeId, schemeOf } from "./frontend/utils/themes.js"

// set theme before Vue app mounts (fixes white scrollbar flash)
const savedTheme = normalizeThemeId(localStorage.getItem("theme") || "dark")
document.documentElement.setAttribute("data-theme", savedTheme)
document.documentElement.setAttribute("data-scheme", schemeOf(savedTheme))

// apply reduced-motion preference before first paint
if (localStorage.getItem("reduceMotion") === "1") {
  document.documentElement.dataset.motion = "reduced"
}

// set accent color before Vue app mounts (fixes flash of default accent)
const savedAccent = localStorage.getItem("accentColor")
if (savedAccent) {
  document.documentElement.style.setProperty("--accent", savedAccent)
}

import { createApp } from "vue"
import { createPinia } from "pinia"
import App from "./frontend/App.vue"
import router from "./frontend/router"
import "@fontsource/instrument-serif/400.css"
import "@fontsource/instrument-serif/400-italic.css"
import "@fontsource/geist-sans/400.css"
import "@fontsource/geist-sans/500.css"
import "@fontsource/geist-sans/600.css"
import "@fontsource/geist-sans/700.css"
import "@fontsource/geist-mono/400.css"
import "@fontsource/geist-mono/500.css"
import "./frontend/assets/index.css"
import "@fortawesome/fontawesome-free/css/all.css"
import { createI18n } from "vue-i18n"
import en from "./locales/en.json"
import ja from "./locales/ja.json"

const i18n = createI18n({
  legacy: false,
  locale: "en", // default
  fallbackLocale: "en",
  messages: { en, ja },
})

const pinia = createPinia()

createApp(App).use(router).use(pinia).use(i18n).mount("#app")
