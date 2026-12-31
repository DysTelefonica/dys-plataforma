import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { ResumenSolicitud } from "../../src/shared/solicitud.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const config = () => loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeEach(async () => {
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await buildApp(config(), { logger, db: createDb<Database>(bd.url, logger) });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const admin = () => firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" });
const calidad = () => firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
const tecnico = () => firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });

const pedir = async (id: number | string, pase = admin(), servidor = app) =>
  servidor.inject({
    url: `/api/solicitudes/${id}`,
    headers: { [CABECERA_PASE]: await pase },
  });

async function resumen(id: number, pase = admin()): Promise<ResumenSolicitud> {
  const res = await pedir(id, pase);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

it("devuelve solo los datos del resumen del Access, sin correos ni usuarios de red", async () => {
  expect(await resumen(1001)).toEqual({
    id: 1001,
    codigo: "PC-2026-0142",
    tipo: "PC",
    tipoNombre: "Propuesta de Cambio",
    estado: "REGISTRO",
    fechaCreacion: "2026-11-20T09:00:00",
    creadaPor: "Persona Prueba02",
    decisionCalidad: null,
    ncAsociada: { id: 41, codigo: "NC-2026-0041" },
    codigoExpediente: "EXP-2026-0412",
    nemotecnico: "NEMO-PRUEBA-412",
    contratistas: ["SUM-A"],
    subsuministradores: ["SUB-C"],
    responsableTecnico: "Persona Prueba03",
    responsableCalidad: "Persona Prueba02",
    rechazada: false,
    rechazo: null,
    idPeticion: null,
  });
});

it.each([
  [1002, "CD_CA", "Concesión/Desviación"],
  [1003, "PC_SUB", "Propuesta de Cambio de subcontratista"],
  [1004, "CD_CA_SUB", "Concesión/Desviación de subcontratista"],
])("la solicitud %i es del tipo %s, con su nombre", async (id, tipo, tipoNombre) => {
  expect(await resumen(id)).toMatchObject({ id, tipo, tipoNombre });
});

it("un Técnico y Calidad abren en lectura una solicitud de otras personas, como en el Access", async () => {
  // Expediente 210: 900003 is not a responsable and 900002 is not its quality manager.
  const deAdministracion = await resumen(1004);
  expect(await resumen(1004, tecnico())).toEqual(deAdministracion);
  expect(await resumen(1004, calidad())).toEqual(deAdministracion);
});

it("abre una solicitud cuyo estado no está en el catálogo, sin nombre de estado", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 99");
  expect((await resumen(1001)).estado).toBeNull();
});

it("[CON-009/creada-por] dice quién la creó y a qué hora, tal como está guardada", async () => {
  await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes
    SET usuariocreacion = 'Persona Prueba09', fechacreacion = '2026-03-29 02:30:15'`);
  expect(await resumen(1001)).toMatchObject({
    creadaPor: "Persona Prueba09",
    fechaCreacion: "2026-03-29T02:30:15",
  });
});

it("[CON-009/no-conformidad-asociada] da su código, solo su número si no se encuentra, o nada", async () => {
  // The Access also shows the ones marked as deleted.
  await ejecutarSql("UPDATE noconformidades_legacy.tbnoconformidades SET borrado = -1");
  await ejecutarSql(
    "UPDATE condor_legacy.tbsolicitudes SET idncasociada = 77 WHERE idsolicitud = 1002",
  );
  await ejecutarSql(
    "UPDATE condor_legacy.tbsolicitudes SET idncasociada = 0 WHERE idsolicitud = 1003",
  );
  expect((await resumen(1001)).ncAsociada).toEqual({ id: 41, codigo: "NC-2026-0041" });
  expect((await resumen(1002)).ncAsociada).toEqual({ id: 77, codigo: null });
  expect((await resumen(1003)).ncAsociada).toBeNull();
  expect((await resumen(1004)).ncAsociada).toBeNull();
});

it("[CON-009/contratistas-y-subsuministradores] van por separado, con nemotécnico o nombre, y una empresa puede estar en los dos", async () => {
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpediente, idsuministrador, contratistaprincipal, subcontratista)
    VALUES (412, 2, 'Sí', 'Sí'), (412, 4, 'No', NULL)`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = ''
    WHERE idsuministrador = 1`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = NULL
    WHERE idsuministrador = 3`);
  expect(await resumen(1001)).toMatchObject({
    contratistas: ["Suministrador Prueba A", "SUM-B"],
    subsuministradores: ["Subcontratista Prueba C", "SUM-B"],
  });
  expect(await resumen(1002)).toMatchObject({ contratistas: ["SUM-B"], subsuministradores: [] });
  expect(await resumen(1004)).toMatchObject({ contratistas: [], subsuministradores: ["SUB-D"] });
});

it("[CON-009/peticion-vinculada] da a cualquier perfil el número de su petición, el menor si hay varias, o nada", async () => {
  expect((await resumen(1001)).idPeticion).toBeNull();
  for (const pase of [admin, calidad, tecnico])
    expect((await resumen(1003, pase())).idPeticion).toBe(1);
  // The most recent one does not win: 3 is newer than 2.
  await ejecutarSql(`UPDATE condor_legacy.tbpeticionessub SET idsolicitud = 1001
    WHERE idpeticionsub IN (2, 3)`);
  expect((await resumen(1001)).idPeticion).toBe(2);
});

it.each([
  ["PENDIENTE", "PENDIENTE"],
  ["", "PENDIENTE"],
  ["aprobado", "APROBADO"],
  ["RECHAZADO", "RECHAZADO PTE REVISIÓN CAMBIOS"],
])(
  "[CON-009/decision-de-calidad] en Modificación, «%s» se lee como «%s»",
  async (guardado, leido) => {
    await sql`UPDATE condor_legacy.tbsolicitudes SET revisioncalidadestado = ${guardado}
    WHERE idsolicitud = 1004`.execute(bd.db);
    expect((await resumen(1004)).decisionCalidad).toBe(leido);
  },
);

it("[CON-009/decision-de-calidad] en Desarrollo Técnico solo cuenta el rechazo activo, y en los demás estados no hay", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET revisioncalidadestado = 'RECHAZADO'");
  expect((await resumen(1003)).decisionCalidad).toBeNull();
  await ejecutarSql(`INSERT INTO condor_legacy.tbrechazos (idsolicitud, esactivo)
    VALUES (1003, 0), (1002, -1)`);
  expect((await resumen(1003)).decisionCalidad).toBeNull();
  await ejecutarSql(
    "INSERT INTO condor_legacy.tbrechazos (idsolicitud, esactivo) VALUES (1003, -1)",
  );
  expect((await resumen(1003)).decisionCalidad).toBe("RECHAZADO");
  expect((await resumen(1002)).decisionCalidad).toBeNull();
});

it("muestra al jefe de proyecto de menor número, o a nadie si no hay", async () => {
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientesresponsables
    (idexpediente, idusuario, esjefeproyecto) VALUES (412, 900001, 'SÍ'), (412, 900004, 'Sí')`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientesresponsables SET esjefeproyecto = 'No'
    WHERE idexpediente = 398`);
  expect((await resumen(1001)).responsableTecnico).toBe("Persona Prueba01");
  expect((await resumen(1002)).responsableTecnico).toBeNull();
});

it("de una rechazada da la fecha, la persona y el motivo del rechazo vigente más reciente", async () => {
  const insertar = (id: number, motivo: string, rehabilitada: string | null) =>
    sql`INSERT INTO condor_legacy.tbcancelaciones (idsolicitud, idestadoanterior, motivo,
      fechacancelacion, usuariocancelacion, fecharehabilitacion)
      VALUES (${id}, 2, ${motivo}, '2026-12-27', 'Persona Prueba09', ${rehabilitada})`.execute(
      bd.db,
    );
  await insertar(1006, "Rehabilitada después", "2026-12-30");
  expect(await resumen(1006)).toMatchObject({
    rechazada: true,
    rechazo: {
      fecha: "2026-12-28T09:00:00",
      usuario: "Persona Prueba02",
      motivo: "Rechazada por Calidad (datos inventados).",
    },
  });
  // Two open records: the highest number wins, even with an earlier date.
  await insertar(1006, "  Motivo nuevo ", null);
  expect((await resumen(1006)).rechazo).toEqual({
    fecha: "2026-12-27T00:00:00",
    usuario: "Persona Prueba09",
    motivo: "Motivo nuevo",
  });
  // A leftover record does not make a solicitud in another state look rejected.
  await insertar(1001, "Resto", null);
  expect(await resumen(1001)).toMatchObject({ rechazada: false, rechazo: null });
});

it("una rechazada sin registro sigue constando como rechazada", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbcancelaciones SET fecharehabilitacion = '2026-12-30'");
  expect(await resumen(1006)).toMatchObject({ rechazada: true, rechazo: null });
});

it("al ver como otra persona, la consulta se atiende y queda anotada con las dos", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const pase = firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", suplantacion });
  expect((await pedir(1004, pase)).statusCode).toBe(200);
  const { rows } = await sql`SELECT actor_id, sujeto_id, modo, metodo, ruta
    FROM condor.auditoria`.execute(bd.db);
  const ruta = "/api/solicitudes/1004";
  expect(rows).toEqual([{ actor_id: 900001, sujeto_id: 900003, modo: "ver", metodo: "GET", ruta }]);
});

it.each(["0", "-1", "1e3", "abc", "2147483648"])("rechaza el número «%s» con 400", async (id) => {
  const res = await pedir(id);
  const error = "El número de solicitud no es válido.";
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

it("si la solicitud o su expediente no existen, responde 404", async () => {
  await ejecutarSql(
    "UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999 WHERE idsolicitud = 1002",
  );
  const error = "No se ha encontrado la solicitud.";
  for (const id of [9999, 1002]) {
    const res = await pedir(id);
    expect([res.statusCode, res.json()]).toEqual([404, { error }]);
  }
});

it("sin pase responde 401, y sin acceso a Condor, 403", async () => {
  expect((await app.inject({ url: "/api/solicitudes/1001" })).statusCode).toBe(401);
  expect((await pedir(1001, firmarPase(claves, {}))).statusCode).toBe(403);
});

it("sin base de datos responde 503", async () => {
  const sinBd = await buildApp(config(), { logger });
  const res = await pedir(1001, admin(), sinBd);
  await sinBd.close();
  const error = "Ahora no se pueden consultar las solicitudes porque no hay base de datos.";
  expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});

it("las opciones de los filtros no se confunden con un número de solicitud", async () => {
  const res = await app.inject({
    url: "/api/solicitudes/opciones",
    headers: { [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioCalidad: true }) },
  });
  expect(res.json()).toHaveProperty("tipos");
});
