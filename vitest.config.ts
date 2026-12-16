import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "src/web/**/*.test.ts", "src/shared/**/*.test.ts"],
    // Un postgres:16 desechable por ejecución; cada fichero crea su propia base dentro de él.
    globalSetup: ["tests/global-setup.ts"],
    // Crear la base de cada fichero y migrarla tarda más con la máquina cargada; 10 s se quedaban cortos.
    hookTimeout: 60_000,
    // Tests pesados (exportar 10.000 filas Excel, varios argon2 seguidos) pasan de 5 s con la máquina cargada.
    testTimeout: 15_000,
  },
});
