import { randomBytes } from "node:crypto";
import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { expect, it, onTestFinished } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "../ayudas.js";
import { darPermisos } from "./permisos-rol.js";
import { crearBd, ejecutar } from "./pg.js";

it("el rol de la aplicación puede listar y anotar la auditoría, y nada más", async () => {
  const bd = await crearBd();
  onTestFinished(() => bd.cerrar());
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  const url = new URL(bd.url);
  url.username = `condor_${randomBytes(6).toString("hex")}`;
  url.password = randomBytes(12).toString("hex");
  const alta = `CREATE ROLE ${url.username} LOGIN PASSWORD '${url.password}'`;
  await sql.raw(alta).execute(bd.db);
  // Twice: the file can be run again after every update.
  await darPermisos(url.username, (orden) => sql.raw(orden).execute(bd.db));
  await darPermisos(url.username, (orden) => sql.raw(orden).execute(bd.db));

  const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
  const claves = await crearClaves();
  const config = loadConfig({
    LANZADERA_JWKS: JSON.stringify(claves.jwks),
    DIRECCION_UTE: "Calle Inventada 5, 00000 Ciudad Prueba",
  });
  const db = createDb<Database>(url.href, logger);
  const app = await buildApp(config, { logger, db });
  onTestFinished(() => app.close());
  const pase = await firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });
  const res = await app.inject({ url: "/api/solicitudes", headers: { [CABECERA_PASE]: pase } });
  expect([res.statusCode, res.json().total]).toEqual([200, 4]);
  const filtro = "/api/solicitudes?suministrador=1";
  const filtrada = await app.inject({ url: filtro, headers: { [CABECERA_PASE]: pase } });
  expect([filtrada.statusCode, filtrada.json().total]).toEqual([200, 2]);
  const resumen = "/api/solicitudes/1006";
  const rechazada = await app.inject({ url: resumen, headers: { [CABECERA_PASE]: pase } });
  expect([rechazada.statusCode, rechazada.json().rechazada]).toEqual([200, true]);
  const peticiones = await app.inject({
    url: "/api/peticiones",
    headers: { [CABECERA_PASE]: pase },
  });
  expect([peticiones.statusCode, peticiones.json().total]).toEqual([200, 3]);
  for (const url of ["/api/peticiones/opciones", "/api/peticiones/1"]) {
    const leida = await app.inject({ url, headers: { [CABECERA_PASE]: pase } });
    expect(leida.statusCode, leida.body).toBe(200);
  }
  // 503: without a folder, but after reading the name from the database.
  for (const url of ["/api/solicitudes/1001/adjuntos/1", "/api/peticiones/1/documento"]) {
    const leida = await app.inject({ url, headers: { [CABECERA_PASE]: pase } });
    expect(leida.statusCode, leida.body).toBe(503);
  }
  const calidad = await firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
  const deCalidad = { [CABECERA_PASE]: calidad };
  const opciones = await app.inject({ url: "/api/solicitudes/opciones", headers: deCalidad });
  expect(opciones.statusCode, opciones.body).toBe(200);
  expect(opciones.json().responsablesCalidad).toHaveLength(2);
  const admin = await firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" });
  const expedientes = await app.inject({
    url: "/api/expedientes?q=0412&responsableCalidad=900002&jefeProyecto=900003",
    headers: { [CABECERA_PASE]: admin },
  });
  expect(expedientes.statusCode, expedientes.body).toBe(200);
  expect(expedientes.json().total).toBe(1);
  for (const url of [
    "/api/registros/cambios?usuario=x&tabla=x&registro=1",
    "/api/registros/cambios/opciones",
    "/api/registros/errores?usuario=x&modulo=x&procedimiento=x",
    "/api/registros/errores/opciones",
  ]) {
    const leida = await app.inject({ url, headers: { [CABECERA_PASE]: admin } });
    expect(leida.statusCode, leida.body).toBe(200);
  }
  for (const headers of [deCalidad, { [CABECERA_PASE]: pase }]) {
    const ficha = await app.inject({ url: "/api/expedientes/412", headers });
    expect(ficha.statusCode, ficha.body).toBe(200);
  }
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const viendo = await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: "900003", suplantacion },
  );
  const headers = { [CABECERA_PASE]: viendo };
  expect((await app.inject({ url: "/api/solicitudes", headers })).statusCode).toBe(200);
  const historial = await app.inject({ url: "/api/solicitudes/1005/historial", headers });
  expect(historial.statusCode, historial.body).toBe(200);
  expect(historial.json().enviosRac).toHaveLength(2);
  const cambios = await app.inject({ url: "/api/solicitudes/1004/cambios-rechazo", headers });
  expect(cambios.statusCode, cambios.body).toBe(200);
  const adjuntos = await app.inject({ url: "/api/solicitudes/1001/adjuntos", headers });
  expect(adjuntos.statusCode, adjuntos.body).toBe(200);
  expect(adjuntos.json().adjuntos).toHaveLength(2);
  const leerDatos = async (id: number) => {
    const url = `/api/solicitudes/${id}/datos`;
    const res = await app.inject({ url, headers: { [CABECERA_PASE]: pase } });
    expect(res.statusCode, res.body).toBe(200);
  };
  for (const id of [1001, 1002, 1003, 1004]) await leerDatos(id);
  // In the states 2, 5, 3 and 4; each one also reads the RAC rounds and the attachments.
  for (const id of [1001, 1002, 1003, 1004]) {
    const url = `/api/solicitudes/${id}/requisitos`;
    const res = await app.inject({ url, headers: { [CABECERA_PASE]: pase } });
    expect(res.statusCode, res.body).toBe(200);
  }
  // Without stored data, they are calculated from the expediente.
  for (const tabla of ["tbdatospcsub", "tbdatoscdca", "tbdatoscdcasub"])
    await sql`DELETE FROM ${sql.table(`condor_legacy.${tabla}`)}`.execute(bd.db);
  for (const id of [1002, 1003, 1004]) await leerDatos(id);
  const anotado = await sql`SELECT actor_id, sujeto_id FROM condor.auditoria`.execute(bd.db);
  expect(anotado.rows).toEqual(Array(4).fill({ actor_id: 900001, sujeto_id: 900003 }));
  for (const orden of [
    "SELECT ruta FROM condor.auditoria",
    "UPDATE condor.auditoria SET ruta = 'x'",
    "DELETE FROM condor.auditoria",
    "TRUNCATE condor.auditoria",
    "DROP TABLE condor.auditoria",
    "ALTER TABLE condor.auditoria DISABLE TRIGGER auditoria_solo_inserciones",
    "CREATE TABLE condor.otra (id integer)",
    "INSERT INTO condor_legacy.tbestados (idestado, nombreestado) VALUES (99, 'x')",
    "DELETE FROM expedientes_legacy.tbexpedientesresponsables",
    "SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT esusuarioadministrador FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
    "SELECT importecontratacion FROM expedientes_legacy.tbexpedientes",
    "SELECT usuariocreacion FROM condor_legacy.tbpeticionessub",
    "SELECT usuariosubida FROM condor_legacy.tbadjuntos",
    "SELECT racdecision FROM condor_legacy.tbdatospc",
    "SELECT racdecision FROM condor_legacy.tbdatoscdca",
    "SELECT descripcionimpactonccont FROM condor_legacy.tbdatoscdcasub",
  ]) {
    await expect(sql.raw(orden).execute(db), orden).rejects.toMatchObject({ code: "42501" });
  }
  // Closed list by column: any extra privilege, also on a whole table, breaks it.
  const { rows } = await sql<{ tabla: string; permiso: string; columnas: string }>`
    SELECT c.oid::regclass::text AS tabla, p AS permiso,
      string_agg(a.attname, ' ' ORDER BY a.attname) AS columnas
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped,
      unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
    WHERE c.relkind = 'r' AND (n.nspname LIKE '%\\_legacy' OR n.nspname = 'condor') AND CASE
      WHEN p IN ('DELETE', 'TRUNCATE') THEN has_table_privilege(c.oid, p)
      ELSE has_column_privilege(c.oid, a.attnum, p) END
    GROUP BY c.oid, p`.execute(db);
  expect(Object.fromEntries(rows.map((r) => [`${r.permiso} ${r.tabla}`, r.columnas]))).toEqual({
    "INSERT condor.auditoria": "actor_id correlacion metodo modo momento ruta sujeto_id",
    "SELECT condor_legacy.tbadjuntos":
      "descripcion etapawf fechasubida idadjunto idsolicitud nombrearchivo tipoaccion",
    "SELECT condor_legacy.tbcancelaciones":
      "fechacancelacion fecharehabilitacion idcancelacion idsolicitud motivo usuariocancelacion",
    "SELECT condor_legacy.tbdatoscdca":
      "afectaapariencia afectafiabilidad afectaintercambiabilidad afectamantenibilidad afectamedioambiente afectaotros afectaprestaciones afectaseguridad afectavidautil cantidadperiodo causanc clasificacionnc decisionfinal descripcionimpactonc efectofechaentrega essuministradorad firmaaprobacionrepresentantesumnombre firmaaprobacionrespcalidadnombre firmaaprobacionrespdisenionombre firmaaprobacionrespingenierianombre firmaaprobacionrespproduccionnombre iddatoscdca identificacionautoridaddiseno identificacionmaterial idsolicitud impactocoste nombrefirmantefinal numcontrato numplanoespecificacion numserielote observacionesfinales observacionesrac raccodigo racnombre refdesviacionesprevias refsuministrador requieremodificacioncontrato suministradornombredir",
    "SELECT condor_legacy.tbdatoscdcasub":
      "afectaapariencia afectafiabilidad afectaintercambiabilidad afectamantenibilidad afectamedioambiente afectaotros afectaprestaciones afectaseguridad afectavidautil cantidadperiodo causanc clasificacionnc decisionfinal descripcionimpactonc efectofechaentrega essubsuministradorad firmaaprobacionrepresentantesumnombre firmaaprobacionrespcalidadnombre firmaaprobacionrespdisenionombre firmaaprobacionrespingenierianombre firmaaprobacionrespproduccionnombre iddatoscdcasub identificacionautoridaddiseno identificacionmaterial idsolicitud impactocoste nombrefirmantefinal numplanoespecificacion numserielote observacionesfinales observacionesrac observacionesracdelegador raccodigo racnombre racnombredelegador refdesviacionesprevias refsubsuministrador refsuministrador requieremodificacioncontrato subsuministradornombredir suministradorprincipalnombredir",
    "SELECT condor_legacy.tbdatospc":
      "cambioafectaamaterial decisionfinal denominacioncontrato descripcionmaterialafectado descripcionpropuestacambio firmaoficinatecnicanombre firmarepsuministradornombre iddatospc idsolicitud impactoclasificacion incidenciacoste incidenciafiabilidad incidenciafuncionamientofuncion incidenciaintercambiabilidad incidenciamantenibilidad incidenciaplazo incidenciaseguridad incidenciavidautilalmacen motivoaumentarnacionalizacion motivocorregirdeficiencias motivomejorarcapacidad motivomejorarcosteeficacia motivomejorarfiabilidad motivomejorarseguridad motivootros motivootrosdetalle nombreautoridaddiseno nombrefirmantefinal numplanoespecificacion objetocontrato obsaprobacionautoridaddiseno obsdecisionfinal observacionesrac raccodigo racnombre refcontratoinspeccionoficial refsuministrador suministradornombredir",
    "SELECT condor_legacy.tbdatospcsub":
      "cambioafectaamaterial decisionfinal denominacioncontrato descripcionmaterialafectado descripcionpropuestacambio firmaoficinatecnicasubsuministradornombre firmarepsubsuministradornombre iddatospcsub idsolicitud impactoclasificacion incidenciacoste incidenciafiabilidad incidenciafuncionamientofuncion incidenciaintercambiabilidad incidenciamantenibilidad incidenciaplazo incidenciaseguridad incidenciavidautilalmacen motivoaumentarnacionalizacion motivocorregirdeficiencias motivomejorarcapacidad motivomejorarcosteeficacia motivomejorarfiabilidad motivomejorarseguridad motivootros motivootrosdetalle nombreautoridaddiseno nombrefirmantefinal numplanoespecificacion objetocontrato obsaprobacionautoridaddiseno obsdecisionfinal observacionesrac observacionesracdelegador raccodigo racnombre racnombredelegador refcontratoinspeccionoficial refsubsuministrador subsuministradornombredir",
    "SELECT condor_legacy.tbestados": "descripcion esestadofinal idestado nombreestado orden",
    "SELECT condor_legacy.tblogcambios":
      "campo fechahora idlogcambio registro suplantadopor tabla tipooperacion usuario valoranterior valornuevo",
    "SELECT condor_legacy.tblogerrores":
      "contexto descripcionerror fechahora idlogerror modulo numeroerror procedimiento suplantadopor usuario",
    "SELECT condor_legacy.tblogestados":
      "fechatransicion idestadoanterior idestadonuevo idlogestado idsolicitud usuariotransicion",
    "SELECT condor_legacy.tbpeticionessub":
      "fechacreacion idexpediente idpeticionsub idsolicitud idsuministrador resultadoevaluacion tipopeticion",
    "SELECT condor_legacy.tbpeticionessubadjuntos":
      "idpeticionsub idpeticionsubadjunto nombrearchivo",
    "SELECT condor_legacy.tbrechazos":
      "cambiostecnico comentarios esactivo fecharechazo idrechazo idsolicitud motivoprincipal usuariorechazo",
    "SELECT condor_legacy.tbsolicitudes":
      "codigosolicitud fechacreacion idestadointerno idexpediente idncasociada idsolicitud revisioncalidadcomentarios revisioncalidadestado tiposolicitud usuariocreacion",
    "SELECT condor_legacy.tbvalidacionrevision":
      "comentarios fechaenvio fecharecepcion id idadjunto idsolicitud ordinal resultado usuario",
    "SELECT expedientes_legacy.tbexpedientes":
      "codexp codexplargo codigoactividad contratistaprincipal fechafincontrato fechafingarantia fechainiciocontrato idexpediente idresponsablecalidad nemotecnico objetocontrato pecal titulo",
    "SELECT expedientes_legacy.tbexpedientesracs": "idexpediente idrac",
    "SELECT expedientes_legacy.tbexpedientesresponsables": "esjefeproyecto idexpediente idusuario",
    "SELECT expedientes_legacy.tbexpedientessuministradores":
      "contratistaprincipal idexpediente idexpedientesuministrador idpadre idsuministrador subcontratista",
    "SELECT expedientes_legacy.tbracs": "idrac rac",
    "SELECT expedientes_legacy.tbsuministradores":
      "consorciopropio idsuministrador nemotecnico nombre",
    "SELECT lanzadera_legacy.tbusuariosaplicaciones": "correousuario fechabaja id nombre",
    "SELECT lanzadera_legacy.tbusuariosaplicacionespermisos":
      "correousuario esusuariocalidad idaplicacion",
    "SELECT noconformidades_legacy.tbnoconformidades": "codigonoconformidad idnoconformidad",
  });
  const otros = await sql`SELECT has_table_privilege('condor.auditoria', 'TRIGGER') AS disparador,
    has_any_column_privilege('condor.auditoria', 'REFERENCES') AS referencias,
    has_sequence_privilege('condor.auditoria_id_seq', 'USAGE, SELECT, UPDATE') AS secuencia`.execute(
    db,
  );
  expect(otros.rows).toEqual([{ disparador: false, referencias: false, secuencia: false }]);
});
