import { defineConfig } from "vitest/config";
import { AJUSTES_WEB } from "./vitest.web.config.js";

export default defineConfig({
  test: {
    ...AJUSTES_WEB,
    include: ["tests/**/*.test.ts", "src/web/**/*.test.ts", "src/shared/**/*.test.ts"],
    // Un postgres:16 desechable por ejecución; cada fichero crea su propia base dentro de él.
    globalSetup: ["tests/global-setup.ts"],
    // Crear la base de cada fichero y migrarla tarda más con la máquina cargada.
    hookTimeout: 60_000,
    testTimeout: 15_000,
  },
});
