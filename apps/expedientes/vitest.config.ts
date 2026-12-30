import { defineConfig } from "vitest/config";

const filtros = process.argv.slice(2).filter((a) => !a.startsWith("-") && a !== "run");
const soloSrc =
  filtros.length > 0 &&
  filtros.every((a) => a === "src" || a.startsWith("src/") || a.startsWith("src\\"));

export default defineConfig({
  test: {
    include: [
      "tests/**/*.test.ts",
      "src/server/**/*.test.ts",
      "src/web/**/*.test.ts",
      "src/shared/**/*.test.ts",
    ],
    // Un postgres:16 desechable por ejecución; cada fichero crea su propia base dentro de él.
    // Si solo se ejecutan pruebas unitarias bajo `src/`, no se levanta PostgreSQL.
    globalSetup: soloSrc ? [] : ["tests/global-setup.ts"],
    // Crear la base de cada fichero y migrarla tarda más con la máquina cargada; 10 s se quedaban cortos.
    hookTimeout: 60_000,
    // Tests pesados (exportar 10.000 filas Excel, varios argon2 seguidos) pasan de 5 s con la máquina cargada.
    testTimeout: 15_000,
  },
});
