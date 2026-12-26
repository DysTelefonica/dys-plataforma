import { configDefaults, defineConfig } from "vitest/config";

/** Compara la réplica con el esquema certificado: necesita la base. */
const CONTRATO = "tests/contrato-legacy.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "sin-base",
          include: ["tests/*.test.ts", "src/web/**/*.test.ts"],
          exclude: [...configDefaults.exclude, CONTRATO],
        },
      },
      {
        test: {
          name: "bd",
          include: ["tests/bd/**/*.test.ts", CONTRATO],
          // Un postgres:16 desechable por ejecución; cada prueba crea su propia base dentro de él.
          globalSetup: ["tests/bd/global-setup.ts"],
          // Los mismos límites que Expedientes: con la máquina cargada, las migraciones pasan de los de serie.
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
