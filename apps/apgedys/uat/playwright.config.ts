import { defineConfig } from "@playwright/test";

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
    launchOptions: { args: ["--lang=es-ES"], env: { ...process.env, LANGUAGE: "es_ES" } },
    timezoneId: "Europe/Madrid",
    screenshot: "only-on-failure",
  },
});
