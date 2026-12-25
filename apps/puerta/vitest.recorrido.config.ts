import { defineConfig } from "vitest/config";

/** Puerta y Lanzadera de verdad, con sus imágenes, y una aplicación mínima. Aparte de `test` porque construye las dos. */
export default defineConfig({
  test: {
    include: ["recorrido/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    hookTimeout: 420_000,
    testTimeout: 60_000,
    // Los pasos siguen un orden: si uno falla, los demás no dicen nada.
    bail: 1,
    // Cada fichero levanta su despliegue: de uno en uno.
    fileParallelism: false,
  },
});
