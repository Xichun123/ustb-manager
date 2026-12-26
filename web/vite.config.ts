import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function keepDistPlaceholder(): Plugin {
  let targetDir = "";
  return {
    name: "keep-dist-placeholder",
    apply: "build",
    configResolved(config) {
      if (process.env.VITEST || config.command !== "build") return;
      targetDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!targetDir) return;
      const target = path.resolve(targetDir, ".keep");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "");
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), keepDistPlaceholder()],
  build: {
    rollupOptions: {
      // Cache React and UI primitives independently of page edits.
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/")
          ) {
            return "react";
          }
          if (
            id.includes("node_modules/@mantine/") ||
            id.includes("node_modules/@floating-ui/") ||
            id.includes("node_modules/@radix-ui/") ||
            id.includes("node_modules/lucide-react/") ||
            id.includes("node_modules/class-variance-authority/") ||
            id.includes("node_modules/clsx/") ||
            id.includes("node_modules/tailwind-merge/")
          ) {
            return "vendor-ui";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8032",
      "/openapi.json": "http://127.0.0.1:8032",
    },
  },
});
