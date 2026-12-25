import { defineConfig } from "@playwright/test";

/*
 * UAT del tablero: navegador real contra el servidor compilado y un PostgreSQL desechable. En serie y sin
 * reintentos, porque los casos escriben datos. Las capturas y el informe quedan en `uat/.resultados`, que
 * Git ignora.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: "./.resultados/fallos",
  reporter: [["list"], ["./informe.ts"]],
  use: {
    viewport: { width: 1366, height: 900 },
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    screenshot: "only-on-failure",
  },
});
