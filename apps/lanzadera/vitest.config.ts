import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "src/web/**/*.test.ts"],
    // Un postgres:16 desechable por ejecución; cada fichero usa su propia base dentro de él.
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/bd-por-fichero.ts"],
    // Los mismos límites que Expedientes: con la máquina cargada, Argon2 y las migraciones pasan de los de serie.
    hookTimeout: 60_000,
    testTimeout: 15_000,
  },
});
