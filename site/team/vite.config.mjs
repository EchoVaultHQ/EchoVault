import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import vue from "@vitejs/plugin-vue"

const path = (p) => fileURLToPath(new URL(p, import.meta.url))

// One classic script and one stylesheet for the product page, which has no build step of its own.
export default defineConfig({
  plugins: [vue()],
  publicDir: false,
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    outDir: path("../../docs/team"),
    lib: { entry: path("main.js"), formats: ["iife"], name: "EchoVaultTeam", fileName: () => "team.js", cssFileName: "team" },
  },
})
