import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The web app is mounted at /riesgos/. The gateway strips that prefix before reaching the server,
// which only knows /api/... and /; in development, the Vite proxy mirrors that behavior.
export default defineConfig({
  base: "/riesgos/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/riesgos/api": {
        target: "http://localhost:8000",
        rewrite: (path) => path.replace(/^\/riesgos/, ""),
      },
    },
  },
});
