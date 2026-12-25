import { defineConfig } from "vitest/config";

// Pruebas de la web: lógica pura, sin base de datos ni Docker (no usa el globalSetup de vitest.config.ts).
export default defineConfig({
  test: { include: ["src/web/**/*.test.ts"] },
});
