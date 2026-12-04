import { defineConfig } from "vite";

export default defineConfig({
  root: "src",
  publicDir: "../public",
  envDir: "..",
  server: {
    proxy: {
      "/api/ndpd-alerts": {
        target: "https://police.nd.edu",
        changeOrigin: true,
        secure: true,
        rewrite: () => "/crime-prevention-safety/news.atom",
      },
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
});
