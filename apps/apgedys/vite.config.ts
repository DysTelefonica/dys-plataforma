import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The web hangs from /apgedys/. The gateway strips that prefix before reaching the server,
// which only knows /api/... and /; in development, the proxy does the same.
export default defineConfig({
  base: "/apgedys/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/apgedys/api": {
        target: "http://localhost:8000",
        rewrite: (path) => path.replace(/^\/apgedys/, ""),
      },
    },
  },
});
