import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import {
  administradoresLegacy,
  permisosLegacyDe,
  personaLegacyDe,
} from "../src/server/permisos-legacy.js";
import { sembrar } from "../src/server/seed-datos.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import { CREDENCIALES, conBd, JORGE, LUCIA, MARTA } from "./helpers.js";

/*
 * S8: la lectura de `lanzadera_legacy` funciona con un rol que solo tiene los GRANT de
 * config/permisos-rol.sql y no puede leer ninguna columna de contraseña: lo que se aplica es lo que se prueba.
 */
const PERMISOS = readFileSync(new URL("../config/permisos-rol.sql", import.meta.url), "utf8");
const GRANTS = PERMISOS.split("\n").filter((l) => l.startsWith("GRANT "));

const ROL = `lectura_${randomBytes(6).toString("hex")}`;
const CLAVE = randomBytes(12).toString("hex");

let dueno: Kysely<Database>;
let lector: Kysely<Database>;

beforeAll(async () => {
  dueno = createDb(process.env.DATABASE_URL ?? "");
  await sembrar(dueno, CREDENCIALES);
  await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD '${CLAVE}'`).execute(dueno);
  for (const grant of GRANTS) await sql.raw(grant.replaceAll("<rol>", ROL)).execute(dueno);
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.username = ROL;
  url.password = CLAVE;
  lector = createDb(url.href);
});
afterAll(async () => {
  await lector.destroy();
  await sql.raw(`DROP OWNED BY ${ROL}`).execute(dueno);
  await sql.raw(`DROP ROLE ${ROL}`).execute(dueno);
  await dueno.destroy();
});

describe("rol de solo lectura sobre lanzadera_legacy (S8)", () => {
  it("el fichero lista los GRANT que se prueban", () => {
    expect(GRANTS.length).toBeGreaterThanOrEqual(3);
    expect(GRANTS.every((g) => g.includes("<rol>"))).toBe(true);
  });

  it("las funciones de lectura de la aplicación funcionan con él", async () => {
    expect(await permisosLegacyDe(lector, LUCIA)).toEqual(
      expect.arrayContaining([
        { idAplicacion: 19, permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true } },
      ]),
    );
    expect(await personaLegacyDe(lector, LUCIA)).toEqual({ activa: true, esAdministrador: false });
    expect(await personaLegacyDe(lector, MARTA)).toEqual({ activa: true, esAdministrador: true });
    expect(await administradoresLegacy(lector, [LUCIA, MARTA, JORGE])).toEqual(new Set([MARTA]));
  });

  it.each([
    "SELECT password FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT passincialplana FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT idaplicacion FROM lanzadera_legacy.tbaplicaciones",
    "SELECT * FROM lanzadera_legacy.tbaplicaciones",
  ])("«%s» falla con permiso denegado", async (consulta) => {
    await expect(sql.raw(consulta).execute(lector)).rejects.toThrow(/permission denied/);
  });

  it("tampoco puede escribir", async () => {
    await expect(
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0`.execute(lector),
    ).rejects.toThrow(/permission denied/);
    expect(await conBd((db) => personaLegacyDe(db, LUCIA))).toEqual({
      activa: true,
      esAdministrador: false,
    });
  });
});
