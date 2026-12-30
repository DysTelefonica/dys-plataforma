import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ROL = `condor_${randomBytes(6).toString("hex")}`;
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
    return sql.raw(orden).execute(trx);
  });

it.each([
  "SELECT count(*) FROM condor_legacy.tbsolicitudes",
  "SELECT count(*) FROM condor_legacy.tbestados",
  "SELECT count(*) FROM condor_legacy.tbtransiciones",
  "SELECT count(*) FROM condor_legacy.tbadjuntos",
  "SELECT count(*) FROM condor_legacy.tbdatospc",
  "SELECT count(*) FROM condor_legacy.tbdatospcsub",
  "SELECT count(*) FROM condor_legacy.tbdatoscdca",
  "SELECT count(*) FROM condor_legacy.tbdatoscdcasub",
  "SELECT count(*) FROM condor_legacy.tblogestados",
  "SELECT count(*) FROM expedientes_legacy.tbexpedientes",
  "SELECT count(*) FROM expedientes_legacy.tbsuministradores",
  "SELECT count(*) FROM expedientes_legacy.tbexpedientessuministradores",
  "SELECT count(*) FROM expedientes_legacy.tbexpedientesresponsables",
  "SELECT id, nombre, correousuario, usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  "SELECT correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
  "SELECT count(*) FROM noconformidades_legacy.tbnoconformidades",
])("permite leer: «%s»", async (orden) => {
  await expect(como(orden)).resolves.toBeDefined();
});

it.each([
  "SELECT 1 FROM condor_legacy.zzbaja_tbsolicitudes",
  "SELECT 1 FROM condor_legacy.zzbaja_tbdatospc",
  "INSERT INTO condor_legacy.tbsolicitudes (idexpediente, tiposolicitud, codigosolicitud, fechacreacion, usuariocreacion) VALUES (1, 'PC', 'X', now(), 'x')",
  "UPDATE condor_legacy.tbsolicitudes SET codigosolicitud = 'x'",
  "DELETE FROM condor_legacy.tbsolicitudes",
  "UPDATE condor_legacy.tbestados SET nombreestado = 'x'",
  "UPDATE expedientes_legacy.tbexpedientes SET estado = 'x'",
  "INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, cif) VALUES (99, 'X')",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "UPDATE noconformidades_legacy.tbnoconformidades SET descripcion = 'x'",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
])("rechaza con 42501: «%s»", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
