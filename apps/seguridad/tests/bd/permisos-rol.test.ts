import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ROL = `seg_${randomBytes(6).toString("hex")}`;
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
  "SELECT count(*) FROM seguridad_legacy.tb0tiporegistros",
  "SELECT count(*) FROM seguridad_legacy.tbcorrespondencia",
  "SELECT count(*) FROM seguridad_legacy.tb0adjuntos",
  "SELECT id, nombre, correousuario, usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  "SELECT correousuario, idaplicacion, esusuarioadministrador FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
])("permite leer: «%s»", async (orden) => {
  await expect(como(orden)).resolves.toBeDefined();
});

it.each([
  "SELECT 1 FROM seguridad_legacy.zzbaja_tb0tiporegistros",
  "SELECT 1 FROM seguridad_legacy.zzbaja_tbcorrespondencia",
  "INSERT INTO seguridad_legacy.tbcorrespondencia (asuntocorrespondencia) VALUES ('x')",
  "UPDATE seguridad_legacy.tbcorrespondencia SET asuntocorrespondencia = 'x'",
  "DELETE FROM seguridad_legacy.tbcorrespondencia",
  "INSERT INTO seguridad_legacy.tblog (idlog, titulo) VALUES (1, 'x')",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
])("rechaza con 42501: «%s»", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
