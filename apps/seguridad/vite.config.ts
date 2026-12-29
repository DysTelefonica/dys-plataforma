import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The web hangs from /seguridad/. The gateway strips that prefix before reaching the server,
// which only knows /api/... and /; in development, the proxy does the same.
export default defineConfig({
  base: "/seguridad/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/seguridad/api": {
        target: "http://localhost:8000",
        rewrite: (path) => path.replace(/^\/seguridad/, ""),
      },
    },
  },
});
