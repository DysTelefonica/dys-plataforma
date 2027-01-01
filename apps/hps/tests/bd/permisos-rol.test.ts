import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ROL = `hps_${randomBytes(6).toString("hex")}`;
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
  "SELECT count(*) FROM hpst_legacy.tbusuarios",
  "SELECT count(*) FROM hpst_legacy.tbusuarioshistoricos",
  "SELECT count(*) FROM hpst_legacy.tbusuariossica",
  "SELECT count(*) FROM hpst_legacy.tbusuariossubcontratas",
  "SELECT count(*) FROM hpst_legacy.tbhps",
  "SELECT count(*) FROM solicitudes_hps_legacy.tbsolicitudes",
  "SELECT count(*) FROM solicitudes_hps_legacy.tbsolicitudesfechas",
  "SELECT count(*) FROM solicitudes_hps_legacy.tbresponsables",
  "SELECT count(*) FROM expedientes_legacy.tbexpedientes",
  "SELECT count(*) FROM expedientes_legacy.tbsuministradores",
  "SELECT id, nombre, correousuario, usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  "SELECT correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
])("permite leer: «%s»", async (orden) => {
  await expect(como(orden)).resolves.toBeDefined();
});

it.each([
  "SELECT 1 FROM hpst_legacy.tbusuariosentidades",
  "SELECT 1 FROM hpst_legacy.tbhpsequivalencia",
  "SELECT 1 FROM hpst_legacy.tbusuarioanexos",
  "SELECT 1 FROM hpst_legacy.tbauxcursos",
  "SELECT 1 FROM hpst_legacy.tbconfiguracionusuariosaccesolocal",
  "SELECT 1 FROM hpst_legacy.tbconsultas",
  "SELECT 1 FROM hpst_legacy.tbjuridicascontratacion",
  'SELECT 1 FROM solicitudes_hps_legacy."zzbaja_copia de tbexpedientes"',
  "SELECT 1 FROM solicitudes_hps_legacy.zzbaja_tbhpsgrado",
  "SELECT 1 FROM solicitudes_hps_legacy.zzbaja_tblogs",
  "INSERT INTO hpst_legacy.tbmotivohps (motivohps) VALUES ('x')",
  "UPDATE hpst_legacy.tbusuarios SET nombre = 'x'",
  "DELETE FROM hpst_legacy.tbusuarios",
  "INSERT INTO solicitudes_hps_legacy.tbresponsables (nombre, correo) VALUES ('x', 'x@ejemplo.invalid')",
  "UPDATE solicitudes_hps_legacy.tbsolicitudes SET estado = 'x'",
  "DELETE FROM solicitudes_hps_legacy.tbsolicitudes",
  "INSERT INTO solicitudes_hps_legacy.tbcorreosenviados (idcorreo, idsolicitud) VALUES (99, 1)",
  "UPDATE expedientes_legacy.tbexpedientes SET estado = 'x'",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
])("rechaza con 42501: «%s»", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
