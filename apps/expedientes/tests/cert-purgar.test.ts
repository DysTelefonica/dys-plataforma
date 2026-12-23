import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { purgarExpedientes } from "../scripts/cert/limpieza.js";
import { crearMigratorWeb } from "../src/server/migrator.js";
import { sembrar } from "../src/server/seed-datos.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Purga puntual de expedientes de certificación (scripts/cert/limpieza.ts, T7 de odd/tasks/gestor-e2e.md):
 * hijas primero y solo si todos llevan «CERT-». Base desechable: réplica + semilla + esquema web + la Lanzadera
 * mínima con la que el recorrido elige a sus personas.
 */

// Los ids de las hijas son MENORES que los de sus padres: el orden de borrado no puede ser el del id.
const AM = 910003;
const LOTE = 910002;
const BASADO = 910001;
const REAL = 910004;

let bd: BdTemporal;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  const web = await crearMigratorWeb(bd.db).migrateToLatest();
  if (web.error) throw web.error;
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, nombre, correousuario, usuariored, esadministrador)
    SELECT n, 'Persona ' || n, 'persona' || n || '@ejemplo.invalid', 'persona' || n, 'No'
    FROM generate_series(1, 40) x(n)`.execute(bd.db);
  // `elegirDatos` exige una persona activa con cada rol (calidad y seguridad), como el recorrido.
  await sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
    VALUES (101, 7, 'Calidad'), (102, 8, 'Seguridad')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, nemotecnico, codexp, contratistaprincipal)
    VALUES (${AM}, NULL, 'CERT-T AM', 'CERT-T', 'CERT-T/AM', 'No'),
           (${LOTE}, ${AM}, 'L1 del CERT-T AM', 'CERT-T_L01', '', 'No'),
           (${BASADO}, ${LOTE}, 'CB1 del L1 del CERT-T AM', 'CERT-T_L01_CB01', 'CERT-T/CB', 'No'),
           (${REAL}, NULL, 'Expediente real', 'REAL', 'REAL/1', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbe2ecola (idexpediente, ordinale2e, fechadeteccion, tipoorigen,
      estado, idusuarioorigen, estadoimportacion)
    VALUES (${AM}, 987654, '2020-01-02 03:04:05', 'Manual', 'Pendiente', 39, 'Pendiente')`.execute(
    bd.db,
  );
}, 120_000);
afterAll(async () => {
  await bd.cerrar();
});

const hay = async (ids: number[]) =>
  (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${ids}::int[])`.execute(bd.db)
  ).rows[0]?.n;

describe("purgarExpedientes", () => {
  it("se niega, sin borrar nada, si la lista incluye un expediente sin «CERT-»", async () => {
    await expect(purgarExpedientes(bd.db, [BASADO, LOTE, AM, REAL])).rejects.toThrow(
      new RegExp(`${REAL}.*CERT-`),
    );
    expect(await hay([AM, LOTE, BASADO, REAL])).toBe(4);
  });

  it("se niega, sin borrar nada, si un derivado no está en la lista o un id no existe", async () => {
    await expect(purgarExpedientes(bd.db, [AM])).rejects.toThrow(/derivan de la lista/);
    await expect(purgarExpedientes(bd.db, [BASADO, 999999])).rejects.toThrow(/999999/);
    expect(await hay([AM, LOTE, BASADO, REAL])).toBe(4);
  });

  it("borra la familia hijas primero (aunque el id de la hija sea menor) y no deja referencias", async () => {
    const lineas: string[] = [];
    await purgarExpedientes(bd.db, [AM, BASADO, LOTE], (l) => lineas.push(l));
    expect(lineas.filter((l) => /limpieza: expediente \d+ eliminado/.test(l))).toEqual([
      `INFO  limpieza: expediente ${BASADO} eliminado`,
      `INFO  limpieza: expediente ${LOTE} eliminado`,
      `INFO  limpieza: expediente ${AM} eliminado`,
    ]);
    expect(await hay([AM, LOTE, BASADO])).toBe(0);
    expect(await hay([REAL])).toBe(1);
    const colas = await sql`SELECT 1 FROM expedientes_legacy.tbe2ecola
      WHERE idexpediente = ANY(${[AM, LOTE, BASADO]}::int[])`.execute(bd.db);
    expect(colas.rows).toHaveLength(0);
    const marca = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
      WHERE titulo LIKE '%CERT-%' OR nemotecnico LIKE '%CERT-%'`.execute(bd.db);
    expect(marca.rows).toHaveLength(0);
  }, 120_000);
});
