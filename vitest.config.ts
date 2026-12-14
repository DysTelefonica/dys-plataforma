import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Un postgres:16 desechable por ejecución; cada fichero crea su propia base dentro de él.
    globalSetup: ["tests/global-setup.ts"],
  },
});
