import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// La web cuelga de /nc/. La puerta quita ese prefijo antes de llegar al servidor, que solo conoce
// /api/... y /; en desarrollo, el proxy hace lo mismo.
export default defineConfig({
  base: "/nc/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/nc/api": {
        target: "http://localhost:8000",
        rewrite: (ruta) => ruta.replace(/^\/nc/, ""),
      },
    },
  },
});
