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

const comoFilas = <T extends Record<string, unknown>>(orden: string) =>
  bd.db.transaction().execute(async (trx) => {
    await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
    const resultado = await sql.raw<T>(orden).execute(trx);
    return resultado.rows;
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

it("permite las escrituras acotadas de la Fase 5B: reversas, cierres, edición, copia, suministradores y log", async () => {
  // Padres creados por el propietario para satisfacer las claves ajenas del esquema certificado.
  await sql`INSERT INTO gestion_riesgos_legacy.tbproyectos (idproyecto) VALUES (500)`.execute(
    bd.db,
  );

  await como(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa
       (idaccionmitigacion, idedicion, fechainicio, fechafinprevista, fechafinreal)
     VALUES (9001, 500, NULL, NULL, NULL)`,
  );
  await como(
    "DELETE FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa WHERE idaccionmitigacion = 9001",
  );
  await como(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa
       (idaccioncontingencia, idedicion, fechainicio, fechafinprevista, fechafinreal)
     VALUES (9002, 500, NULL, NULL, NULL)`,
  );
  await como(
    "DELETE FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa WHERE idaccioncontingencia = 9002",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle SET fechafinreal = NULL WHERE idaccionmitigacion = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle SET fechafinreal = NULL WHERE idaccioncontingencia = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgos SET estado = 'Cerrado', fechaestado = NULL, priorizacion = 1, hayerrorenriesgo = NULL, coloricono = NULL WHERE idriesgo = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplanmitigacionppal SET nombreicono = NULL WHERE idmitigacion = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle SET nombreicono = NULL WHERE idaccionmitigacion = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciappal SET nombreicono = NULL WHERE idcontingencia = -1",
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle SET nombreicono = NULL WHERE idaccioncontingencia = -1",
  );
  await como(
    `UPDATE gestion_riesgos_legacy.tbproyectosediciones
       SET fechaedicion = NULL, elaborado = NULL, revisado = NULL, aprobado = NULL,
           fechapublicacion = NULL, comentarios = NULL, permitidoimprimirexcel = NULL,
           fechamaxproximapublicacion = NULL, usuariocalidadrechazapropuesta = NULL,
           nombrearchivoinforme = NULL, iddocumentoagedo = NULL
     WHERE idedicion = -1`,
  );
  await como(
    "UPDATE gestion_riesgos_legacy.tbproyectos SET fechacierre = NULL, fechamaxproximapublicacion = NULL WHERE idproyecto = -1",
  );

  const edicion = await comoFilas<{ idedicion: number }>(
    `INSERT INTO gestion_riesgos_legacy.tbproyectosediciones
       (idproyecto, fechaedicion, edicion, elaborado, revisado, aprobado, permitidoimprimirexcel, propuestaesultimaedicion, fechamaxproximapublicacion)
     VALUES (500, NULL, 1, NULL, NULL, NULL, NULL, 0, NULL)
     RETURNING idedicion`,
  );
  const idEdicion = edicion[0]?.idedicion;
  expect(typeof idEdicion).toBe("number");

  const riesgo = await comoFilas<{ idriesgo: number }>(
    `INSERT INTO gestion_riesgos_legacy.tbriesgos
       (idedicion, codigounico, codigoriesgo, estado, fechaestado, priorizacion)
     VALUES (${idEdicion}, 'EXP-PRUEBA-01-R001', 'R001', 'Abierto', NULL, NULL)
     RETURNING idriesgo`,
  );
  const idRiesgo = riesgo[0]?.idriesgo;
  expect(typeof idRiesgo).toBe("number");

  const pm = await comoFilas<{ idmitigacion: number }>(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigacionppal
       (idriesgo, codmitigacion, disparadordelplan, fechadeactivacion, fechadesactivacion)
     VALUES (${idRiesgo}, 'PM-01', 'Disparador de prueba', NULL, NULL)
     RETURNING idmitigacion`,
  );
  await como(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle
       (idmitigacion, codaccion, accion, responsableaccion, fechainicio, fechafinprevista, fechafinreal)
     VALUES (${pm[0]?.idmitigacion}, 'AM-01', 'Acción de prueba', 'Persona Prueba01', NULL, NULL, NULL)`,
  );

  const pc = await comoFilas<{ idcontingencia: number }>(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciappal
       (idriesgo, codcontingencia, disparadordelplan, fechadeactivacion, fechadesactivacion, estado)
     VALUES (${idRiesgo}, 'PC-01', 'Disparador de prueba', NULL, NULL, 'Definido')
     RETURNING idcontingencia`,
  );
  await como(
    `INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
       (idcontingencia, codaccion, accion, responsableaccion, fechainicio, fechafinprevista, fechafinreal)
     VALUES (${pc[0]?.idcontingencia}, 'AC-01', 'Acción de prueba', 'Persona Prueba01', NULL, NULL, NULL)`,
  );

  await como(
    `INSERT INTO gestion_riesgos_legacy.tbproyectosedicionessuministradores (idedicion, idsuministrador, idanexo)
     VALUES (${idEdicion}, 1, NULL)`,
  );
  await como(
    `INSERT INTO gestion_riesgos_legacy.tblogpublicaciones
       (idedicion, fechapreparadaparapublicar, usuariofechapreparadaparapublicar, fechapreparadaparapublicarquitar, usuariofechapreparadaparapublicarquitar, fechapublicacion, usuariofechapublicacion, propuestarechazadaporcalidadfecha, propuestarechazadaporcalidadmotivo, fecharegistro)
     VALUES (${idEdicion}, NULL, NULL, NULL, NULL, NULL, 'Persona Prueba03', NULL, NULL, now())`,
  );
});

it.each([
  "UPDATE gestionriesgos.auditoria SET ruta = '/x'",
  "DELETE FROM gestionriesgos.auditoria",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosmeta",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachecontrolcambiosrow",
  "SELECT 1 FROM gestion_riesgos_legacy.tbcachepublicabilidadedicion",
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
  "INSERT INTO gestion_riesgos_legacy.tbultimoproyecto (idproyecto) VALUES (1)",
  "UPDATE gestion_riesgos_legacy.tbultimoproyecto SET usuario = 'x' WHERE idproyecto = -1",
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
  "DELETE FROM noconformidades_legacy.tbnoconformidades",
  "DELETE FROM gestion_riesgos_legacy.tbproyectosediciones",
  "UPDATE gestion_riesgos_legacy.tbproyectosediciones SET edicion = 9",
  "DELETE FROM gestion_riesgos_legacy.tbriesgos",
  "UPDATE gestion_riesgos_legacy.tbriesgos SET descripcion = 'x'",
  "UPDATE gestion_riesgos_legacy.tbriesgos SET nombreicono = 'x'",
  "DELETE FROM gestion_riesgos_legacy.tblogpublicaciones",
  "UPDATE gestion_riesgos_legacy.tblogpublicaciones SET fechapublicacion = now()",
  "UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle SET accion = 'x'",
  "UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle SET accion = 'x'",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa (idaccionmitigacion, estado) VALUES (1, 'x')",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa (idaccioncontingencia, estado) VALUES (1, 'x')",
  "INSERT INTO gestion_riesgos_legacy.tbriesgosnc (id) VALUES (1)",
  "DELETE FROM gestion_riesgos_legacy.tbriesgosnc",
  "INSERT INTO gestion_riesgos_legacy.tbcambiosparapublicacion (idcambio, idproyecto, edicionfinal) VALUES (1, 1, 1)",
  "DELETE FROM gestion_riesgos_legacy.tbcambiosparapublicacion",
  "INSERT INTO gestion_riesgos_legacy.tbcachepublicabilidadedicion (idedicion, tipo, idriesgo, algoritmoversion, updatedat) VALUES (1, 'E', 1, 1, now())",
  "DELETE FROM gestion_riesgos_legacy.tbcachepublicabilidadedicion",
  "INSERT INTO agedo20_legacy.tbdocumentos (iddocumento, codigo) VALUES (1, 'GR-1')",
  "UPDATE agedo20_legacy.tbdocumentos SET titulo = 'x'",
  "DELETE FROM agedo20_legacy.tbdocumentos",
])("«%s» da error de permisos", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
