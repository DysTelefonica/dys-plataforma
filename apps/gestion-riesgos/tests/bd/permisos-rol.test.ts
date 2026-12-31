import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* Verifies that config/permisos-rol.sql enforces Phase 2B least privilege (closed GRANT list). */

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
  await como(
    "SELECT idorganocontratacion, organocontratacion FROM expedientes_legacy.tborganoscontratacion",
  );
  await como("SELECT idexpediente, idrac FROM expedientes_legacy.tbexpedientesracs");
  await como("SELECT idrac, correo FROM expedientes_legacy.tbracs");
});

it("permite escribir en las tablas autorizadas de Fase 2A y Fase 2B usando IDENTITY nativa", async () => {
  await como(
    `INSERT INTO gestion_riesgos_legacy.tbproyectos (proyecto, juridica) VALUES ('PRUEBA-PERM', 'J1')`,
  );
  await como(
    `UPDATE gestion_riesgos_legacy.tbproyectos SET nombreproyecto = 'Actualizado' WHERE proyecto = 'PRUEBA-PERM'`,
  );
  await como(`DELETE FROM gestion_riesgos_legacy.tbproyectos WHERE proyecto = 'PRUEBA-PERM'`);
  await como(`DELETE FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = -1`);
  await como(
    `UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle SET fechafinreal = NULL WHERE idaccionmitigacion = -1`,
  );
  await como(
    `UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle SET fechafinreal = NULL WHERE idaccioncontingencia = -1`,
  );
  await como(
    `DELETE FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa WHERE idedicion = -1`,
  );
  await como(
    `DELETE FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa WHERE idedicion = -1`,
  );
  await como(`DELETE FROM gestion_riesgos_legacy.tbultimoproyecto WHERE idproyecto = -1`);
  await como(`DELETE FROM gestion_riesgos_legacy.tbanexos WHERE idproyecto = -1`);
  await como(
    `DELETE FROM gestion_riesgos_legacy.tbproyectoedicionescorreorevision WHERE idedicion = -1`,
  );
});

it.each([
  "UPDATE gestionriesgos.auditoria SET ruta = '/x'",
  "DELETE FROM gestionriesgos.auditoria",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosmeta",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosrow",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachepublicabilidadedicion",
  "SELECT 1 FROM gestion_riesgos_legacy.tbvaloresposiblesmitigacion",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosnc (id) VALUES (1)",
  "INSERT INTO gestion_riesgos_legacy.tbbibliotecariesgos (codigo) VALUES ('R-PR-99')",
  "DELETE FROM gestion_riesgos_legacy.tbcambios WHERE idproyecto = -1",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle (idmitigacion) VALUES (1)",
  "DELETE FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle WHERE idaccionmitigacion = -1",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetalle (idcontingencia) VALUES (1)",
  "DELETE FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle WHERE idaccioncontingencia = -1",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa (idaccionmitigacion) VALUES (1)",
  "UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa SET estado = 'x' WHERE idedicion = -1",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa (idaccioncontingencia) VALUES (1)",
  "UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa SET estado = 'x' WHERE idedicion = -1",
  "INSERT INTO gestion_riesgos_legacy.tbanexos (titulo) VALUES ('X')",
  "UPDATE gestion_riesgos_legacy.tbanexos SET titulo = 'X' WHERE idproyecto = -1",
  "INSERT INTO gestion_riesgos_legacy.tbproyectoedicionescorreorevision (idedicion) VALUES (1)",
  "UPDATE gestion_riesgos_legacy.tbproyectoedicionescorreorevision SET usuariocalidad = 'x' WHERE idedicion = -1",
  "DELETE FROM agedo20_legacy.tbdocumentos",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "DELETE FROM expedientes_legacy.tbexpedientes",
  "SELECT descripcion FROM expedientes_legacy.tborganoscontratacion",
  "INSERT INTO expedientes_legacy.tborganoscontratacion (organocontratacion) VALUES ('x')",
  "UPDATE expedientes_legacy.tborganoscontratacion SET organocontratacion = 'x'",
  "DELETE FROM expedientes_legacy.tborganoscontratacion",
  "SELECT idracexpediente FROM expedientes_legacy.tbexpedientesracs",
  "INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac) VALUES (1, 1)",
  "UPDATE expedientes_legacy.tbexpedientesracs SET idrac = 1",
  "DELETE FROM expedientes_legacy.tbexpedientesracs",
  "SELECT rac FROM expedientes_legacy.tbracs",
  "SELECT descripcion FROM expedientes_legacy.tbracs",
  "INSERT INTO expedientes_legacy.tbracs (rac) VALUES ('x')",
  "UPDATE expedientes_legacy.tbracs SET correo = 'x'",
  "DELETE FROM expedientes_legacy.tbracs",
  "DELETE FROM noconformidades_legacy.tbnoconformidades",
])("«%s» da error de permisos", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
