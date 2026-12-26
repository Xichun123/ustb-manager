import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // Cache React independently of page edits while keeping routes available offline.
      output: { manualChunks: { react: ["react", "react-dom/client"] } },
    },
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8032",
      "/openapi.json": "http://127.0.0.1:8032",
    },
  },
});
