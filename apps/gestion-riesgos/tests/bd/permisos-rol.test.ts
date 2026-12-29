import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* Verifies that config/permisos-rol.sql enforces Phase 1 least privilege (closed GRANT list). */

const ROL = `gr_${randomBytes(6).toString("hex")}`;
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

it("permite insertar y leer en gestionriesgos.auditoria y leer las tablas legacy autorizadas", async () => {
  await como(
    `INSERT INTO gestionriesgos.auditoria (momento, actor_id, sujeto_id, modo, metodo, ruta, correlacion)
     VALUES (now(), 7, 42, 'ver', 'GET', '/api/me', 'corr-1')`,
  );
  await como("SELECT id FROM gestionriesgos.auditoria");
  await como("SELECT idproyecto FROM gestion_riesgos_legacy.tbproyectos");
  await como("SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos");
  await como(
    "SELECT id, nombre, correousuario, usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  );
  await como("SELECT idexpediente FROM expedientes_legacy.tbexpedientes");
});

it.each([
  "UPDATE gestionriesgos.auditoria SET ruta = '/x'",
  "DELETE FROM gestionriesgos.auditoria",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosmeta",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosrow",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachepublicabilidadedicion",
  "INSERT INTO gestion_riesgos_legacy.tbproyectos (proyecto) VALUES ('X')",
  "UPDATE gestion_riesgos_legacy.tbproyectos SET proyecto = 'X'",
  "DELETE FROM gestion_riesgos_legacy.tbproyectos",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosnc (id) VALUES (1)",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "DELETE FROM expedientes_legacy.tbexpedientes",
  "DELETE FROM noconformidades_legacy.tbnoconformidades",
])("«%s» da error de permisos", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
