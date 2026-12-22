import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CADENA_CONTRATISTAS } from "../src/server/exportar.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});

describe("locale de la base desechable", () => {
  it("usa ICU es-ES, como el ensayo", async () => {
    const { rows } = await sql<{ datlocprovider: string; daticulocale: string }>`
      SELECT datlocprovider, daticulocale FROM pg_database WHERE datname = current_database()`.execute(
      bd.db,
    );
    expect(rows).toEqual([{ datlocprovider: "i", daticulocale: "es-ES" }]);
  });
});

/** Cadena de contratistas principales de un expediente con esos nemotécnicos (sin COLLATE: manda el locale de la base). */
let siguiente = 100;
async function cadena(nemotecnicos: string[]): Promise<string | null> {
  const exp = siguiente++;
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp)
    VALUES (${exp}, 'Orden', ${`ORD/${exp}`})`.execute(bd.db);
  for (const [i, nemo] of nemotecnicos.entries()) {
    const emp = exp * 100 + i;
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico)
      VALUES (${emp}, ${`Empresa ${emp}`}, ${`B${emp}`}, ${nemo})`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, contratistaprincipal)
      VALUES (${exp}, ${emp}, 'Sí')`.execute(bd.db);
  }
  const { rows } = await sql<{ c: string | null }>`SELECT ${CADENA_CONTRATISTAS} AS c
    FROM expedientes_legacy.tbexpedientes e WHERE e.idexpediente = ${exp}`.execute(bd.db);
  return rows[0]?.c ?? null;
}

describe("orden de CADENA_CONTRATISTAS", () => {
  it("tildes y mayúsculas", async () => {
    expect(await cadena(["ebanz", "Ébano", "Eba"])).toBe("Eba|Ébano|ebanz");
    expect(await cadena(["Gamma", "beta", "ALFA"])).toBe("ALFA|beta|Gamma");
  });
  it("dígitos antes que letras, comparados como texto", async () => {
    expect(await cadena(["ALFA", "2ALFA", "10ALFA"])).toBe("10ALFA|2ALFA|ALFA");
  });
});

/**
 * Signos: decisión de SANEAMIENTO (corr. e3122b8e, 2026-12-22). La web ordena en PostgreSQL (`ORDER BY nemotecnico,
 * nombre`, sin COLLATE, con el locale de la base: ICU es-ES en el ensayo y en producción), no imita a Jet. Medido en el
 * ensayo: «A B|A_B|A-C|A.C|AA|AB». Jet (CollatingOrder 3082) da «A B|A.C|A_B|AA|AB|A-C» (ignora el guion), pero ese
 * orden solo existe con el Access sobre .accdb, donde la web no escribe; con el Access sobre PG el ORDER BY se resuelve
 * en el servidor (pendiente de que Expedientes lo confirme).
 */
describe("orden de CADENA_CONTRATISTAS con signos (ICU es-ES, como el ensayo)", () => {
  it("seis valores con espacio, punto, guion bajo y guion: el orden medido en el ensayo", async () => {
    expect(await cadena(["AA", "A B", "A-C", "AB", "A_B", "A.C"])).toBe("A B|A_B|A-C|A.C|AA|AB");
  });
  it("espacio y guion", async () => {
    expect(await cadena(["AA", "A B", "A-C"])).toBe("A B|A-C|AA");
  });
  it("punto, guion bajo y letras", async () => {
    expect(await cadena(["AB", "A_B", "A.C"])).toBe("A_B|A.C|AB");
  });
  it("guion dentro de una palabra (UTE-B)", async () => {
    expect(await cadena(["UTEA", "UTE-B", "UTE ALFA"])).toBe("UTE ALFA|UTE-B|UTEA");
  });
  it("apóstrofo", async () => {
    expect(await cadena(["ONA", "O'NEIL", "OM"])).toBe("O'NEIL|OM|ONA");
  });
});
