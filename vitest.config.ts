import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Los tests comparten una BD real (necesitan DATABASE_URL): una sola vez migrada, sin paralelo.
    globalSetup: ["tests/global-setup.ts"],
    fileParallelism: false,
  },
});
