import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: "sin-base", include: ["tests/*.test.ts", "src/web/**/*.test.ts"] },
      },
      {
        test: {
          name: "bd",
          include: ["tests/bd/**/*.test.ts"],
          // Disposable postgres:16 per run; each test creates its own database inside it.
          globalSetup: ["tests/bd/global-setup.ts"],
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
