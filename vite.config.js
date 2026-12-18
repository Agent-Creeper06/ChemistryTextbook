import { defineConfig } from "vite";

// base: "./" позволяет размещать сборку в подкаталоге GitHub Pages
// (например, https://<user>.github.io/<repo>/) без изменения путей.
export default defineConfig({
  base: "./",
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 4096,
  },
});
