import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// La web cuelga de /expedientes/. La puerta quita ese prefijo antes de llegar al servidor, que solo conoce
// /api/... y /; en desarrollo lo hace el proxy. `BASE_WEB=/` la compila para servirla sin puerta (local y UAT).
export default defineConfig({
  base: process.env.BASE_WEB ?? "/expedientes/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/expedientes/api": {
        target: "http://localhost:8000",
        rewrite: (ruta) => ruta.replace(/^\/expedientes/, ""),
      },
    },
  },
});
