import { defineConfig } from "vite";

export default defineConfig({
  root: "src",
  publicDir: "../public",
  envDir: "..",
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
});
