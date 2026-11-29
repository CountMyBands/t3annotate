import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/main/index.ts"),
          speechWorker: resolve(__dirname, "src/main/workers/speechWorker.ts"),
          hookWorker: resolve(__dirname, "src/main/workers/hookWorker.ts"),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } } },
  },
  renderer: {
    resolve: {
      alias: {
        "~": resolve(__dirname, "src/renderer/src"),
        "gt-react": resolve(__dirname, "src/renderer/src/shims/gt-react.ts"),
      },
    },
    plugins: [react(), tailwindcss()],
  },
});
