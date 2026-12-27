import { defineConfig } from "vitest/config";

// `BASE_URL` es la base de la web (`vite.config.ts`), para que las direcciones que se pintan sean las reales; la
// hoja de estilos se deja pasar para que una prueba pueda leerla (`?raw`).
export const AJUSTES_WEB = {
  env: { BASE_URL: "/desarrollo/" },
  css: { include: [/styles\.css/] },
};

// Pruebas de la web: lógica pura, sin base de datos ni Docker (no usa el globalSetup de vitest.config.ts).
export default defineConfig({
  test: {
    include: ["src/web/**/*.test.ts"],
    ...AJUSTES_WEB,
  },
});
