import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* Lo que config/permisos-rol.sql deja cerrado. Que con él funciona la web lo prueban los recorridos de uat/. */

const ROL = `nc_${randomBytes(6).toString("hex")}`;
let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
  await sql.raw(`CREATE ROLE ${ROL}`).execute(bd.db);
  await darPermisos(ROL, (orden) => sql.raw(orden).execute(bd.db));
});
afterAll(async () => {
  await sql.raw(`DROP OWNED BY ${ROL}`).execute(bd.db);
  await sql.raw(`DROP ROLE ${ROL}`).execute(bd.db);
  await bd.cerrar();
});

const como = (orden: string) =>
  bd.db.transaction().execute(async (trx) => {
    await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
    await sql.raw(orden).execute(trx);
  });
const COLA = "correos_legacy.tbcorreosenviados";

it("en la cola de correo se añade", async () => {
  await como(`INSERT INTO ${COLA} (asunto, cuerpohtml) VALUES ('x', 0)`);
  const { rows } = await sql.raw(`SELECT asunto FROM ${COLA}`).execute(bd.db);
  expect(rows).toEqual([{ asunto: "x" }]);
});

it.each([
  `SELECT 1 FROM ${COLA}`,
  `UPDATE ${COLA} SET asunto = 'y'`,
  `DELETE FROM ${COLA}`,
  `INSERT INTO ${COLA} (asunto) VALUES ('x') RETURNING idcorreo`,
  "DELETE FROM noconformidades_legacy.tbnoconformidades",
  "DELETE FROM noconformidades_legacy.tbnoconformidadesauditoria",
  "UPDATE noconformidades_legacy.tblog SET usuario = 'x'",
  "DELETE FROM noconformidades_legacy.tblog",
  "DELETE FROM noconformidades_legacy.tblogauditoria",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosnc DEFAULT VALUES",
  "DELETE FROM expedientes_legacy.tbexpedientes",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
])("«%s» da error", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
