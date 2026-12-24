import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Construye la imagen una vez; cada fichero levanta sus contenedores.
    globalSetup: ["tests/global-setup.ts"],
    hookTimeout: 60_000,
    testTimeout: 15_000,
  },
});
