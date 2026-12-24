import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// La web cuelga de /desarrollo/. La puerta quita ese prefijo antes de llegar al servidor, que solo
// conoce /api/... y /; en desarrollo, el proxy hace lo mismo.
export default defineConfig({
  base: "/desarrollo/",
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: {
    proxy: {
      "/desarrollo/api": {
        target: "http://localhost:8000",
        rewrite: (ruta) => ruta.replace(/^\/desarrollo/, ""),
      },
    },
  },
});
