import { defineConfig } from "@playwright/test";

/*
 * UAT de la ficha del expediente (uat/datos/casos-ficha.json). Se lanza con `pnpm uat`.
 * Un solo trabajador y en orden, porque los casos escriben datos. La base, la semilla y la aplicación
 * las prepara `global-setup.ts` (no hay `webServer`: arrancaría antes de que exista la base).
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  outputDir: "./.resultados/capturas-fallos",
  reporter: [
    ["list"],
    ["html", { outputFolder: "./.resultados/informe", open: "never" }],
    ["json", { outputFile: "./.resultados/resultados.json" }],
    // Al terminar genera uat/.resultados/ejecucion-<fecha>.html con las evidencias enlazadas.
    ["./informe-html.ts"],
  ],
  use: {
    viewport: { width: 1366, height: 768 },
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    screenshot: "only-on-failure",
    trace: "off",
    video: "off",
  },
});
