import { defineConfig } from "@playwright/test";

/*
 * UAT de la entrada, el menú, las búsquedas y la ficha: navegador real contra el servidor y la web compilados, detrás de una puerta de prueba. Sin
 * reintentos: un fallo se ve. Las evidencias y el informe quedan en `uat/.resultados`, que Git ignora.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: "./.resultados/fallos",
  reporter: [["list"], ["./informe.ts"]],
  use: {
    viewport: { width: 1366, height: 768 },
    locale: "es-ES",
    // Las casillas de fecha usan el idioma del navegador, no el de la página.
    launchOptions: { args: ["--lang=es-ES"], env: { ...process.env, LANGUAGE: "es_ES" } },
    timezoneId: "Europe/Madrid",
    screenshot: "only-on-failure",
  },
});
