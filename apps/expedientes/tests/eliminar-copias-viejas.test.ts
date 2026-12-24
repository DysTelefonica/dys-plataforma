import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { sembrar } from "../src/server/seed-datos.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Eliminar un expediente que sigue en las tres copias viejas (réplica 0021): `agedys_legacy.tbexpedientesanualidades`, `agedys_legacy.tbexpedientescodigocompras` y
 * `hpst_legacy.tbusuariosentidades` ya no se comprueban ni tienen clave ajena hacia `tbexpedientes`, así que el
 * expediente se elimina con 200 y esas filas quedan tal cual (la web no escribe en otras aplicaciones). Datos sintéticos
 * en el rango 9.600.000, en una base desechable.
 */

const X = 9_600_001;
const COPIAS: [string, string][] = [
  ["agedys_legacy.tbexpedientesanualidades", "idanualidad"],
  ["agedys_legacy.tbexpedientescodigocompras", "id"],
  ["hpst_legacy.tbusuariosentidades", "id"],
];

let bd: BdTemporal;
let app: FastifyInstance;

/** Todas las filas de las tres copias con el id del expediente, tal cual, para comprobar que no cambia ni una. */
const copias = async () =>
  Promise.all(
    COPIAS.map(
      async ([tabla, pk]) =>
        (
          await sql<{ fila: unknown }>`SELECT to_jsonb(t) AS fila FROM ${sql.table(tabla)} t
            WHERE idexpediente = ${X} ORDER BY ${sql.ref(pk)}`.execute(bd.db)
        ).rows,
    ),
  );

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-24T10:00:00Z"),
  });
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

describe("las copias viejas ya no impiden eliminar", () => {
  it("un expediente con filas en las tres copias se elimina (200) y las filas de las copias quedan intactas", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, cods4h, contratistaprincipal)
      VALUES (${X}, 'Con copias viejas', 'EXP/COP-1', 'S4H-COP-1', 'No')`.execute(bd.db);
    await sql`INSERT INTO agedys_legacy.tbexpedientesanualidades (idanualidad, idexpediente)
      VALUES (9600101, ${X}), (9600102, ${X})`.execute(bd.db);
    await sql`INSERT INTO agedys_legacy.tbexpedientescodigocompras (id, idexpediente, codcompras)
      VALUES (9600111, ${X}, 'C-COP-1')`.execute(bd.db);
    await sql`INSERT INTO hpst_legacy.tbusuariosentidades (id, idexpediente)
      VALUES (9600121, ${X})`.execute(bd.db);
    const antes = await copias();
    expect(antes.map((f) => f.length)).toEqual([2, 1, 1]);

    const cookie = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({
      method: "DELETE",
      url: `/api/expedientes/${X}`,
      headers: cookie,
    });

    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: X, idpadre: null });
    const quedan = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${X}`.execute(bd.db);
    expect(quedan.rows[0]?.n).toBe(0);
    expect(await copias()).toEqual(antes);
  });
});
