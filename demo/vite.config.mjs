import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import vue from "@vitejs/plugin-vue"

// The app asks Electron's custom protocols for audio and covers; the demo serves them from ./media instead.
const media = {
  name: "demo-media",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("/src/") || id.includes("node_modules")) return
    return code.replace(/echovault-audio:\/\/(?:local|youtube|server\/\$\{serverId\})\/|echovault:\/\/\/?/g, "./media/")
  },
}

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [media, vue()],
  publicDir: false,
  // emptyOutDir stays off so docs/demo/media survives; `npm run demo:build` clears the old bundle itself
  build: { outDir: "../docs/demo", emptyOutDir: false },
})
