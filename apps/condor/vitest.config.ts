import { configDefaults, defineConfig } from "vitest/config";

/** Compares the replica against the certified schema: requires the database. */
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
          // Disposable postgres:16 per run; each test creates its own database inside it.
          globalSetup: ["tests/bd/global-setup.ts"],
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
