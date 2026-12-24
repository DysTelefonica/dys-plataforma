import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const leer = (fichero: string) =>
  readFileSync(join(import.meta.dirname, "..", fichero), "utf8").replaceAll("\r\n", "\n");

describe("arranque de la imagen", () => {
  it("la entrada solo migra y arranca el servidor: nunca siembra", () => {
    const ordenes = leer("docker-entrypoint.sh")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"));
    expect(ordenes).toEqual([
      "set -e",
      "node dist/server/migrate.js",
      "exec node dist/server/index.js",
    ]);
  });
});

describe("compose.yml local", () => {
  it("POSTGRES_PASSWORD y SESSION_SECRET son obligatorias, sin valor por defecto, también dentro de DATABASE_URL", () => {
    const local = leer("compose.yml");
    expect(local).toMatch(/POSTGRES_PASSWORD: \$\{POSTGRES_PASSWORD:\?[^}]+\}/);
    expect(local).toMatch(/SESSION_SECRET: \$\{SESSION_SECRET:\?[^}]+\}/);
    expect(local).toMatch(
      /DATABASE_URL: postgres:\/\/expedientes:\$\{POSTGRES_PASSWORD:\?[^}]+\}@db/,
    );
    // Ninguna otra forma de dar valor: ni literal ni `:-` por defecto.
    expect(local).not.toMatch(/^\s+(?:POSTGRES_PASSWORD|SESSION_SECRET):\s*[^$\s]/m);
    expect(local).not.toMatch(/\$\{(?:POSTGRES_PASSWORD|SESSION_SECRET):-/);
  });
});
