import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { RequisitosSolicitud } from "../../src/shared/requisitos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const opciones = { serviceName: "prueba", environment: "test", stdout: sink, stderr: sink };
const logger = createLogger({ ...opciones, level: "DEBUG" });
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

const pedir = async (
  id: number | string,
  permisos: Record<string, boolean> = { EsUsuarioTecnico: true },
  extra: Record<string, unknown> = {},
  servidor = app,
) =>
  servidor.inject({
    url: `/api/solicitudes/${id}/requisitos`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003", ...extra }) },
  });
const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);
const poner = (id: number, estado: number, revision = "PENDIENTE") =>
  sql`UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${estado},
    revisioncalidadestado = ${revision} WHERE idsolicitud = ${id}`.execute(bd.db);

async function requisitos(id: number): Promise<RequisitosSolicitud["requisitos"]> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().requisitos;
}
/** Whether each requirement is met, in the order of the Access. */
const estados = async (id: number, estado: number) => {
  await poner(id, estado);
  return (await requisitos(id)).map((r) => r.estado);
};

it("[CON-009/lista-de-requisitos] cada estado tiene los suyos, con el texto del Access, y los dos finales ninguno", async () => {
  const LISTAS = [
    [["datos-generales", "Completar pestaña 'Datos Generales'", "cumplido"]],
    [["revision-alcance", "Revisión del alcance (Manual)", "manual"]],
    [["parte-tecnica", "Completar pestañas 'Detalle y Descripción' y 'Motivos'", "cumplido"]],
    [
      ["informacion-jp", "Validar la información indicada por el JP", "manual"],
      ["aprobacion-suministrador", "Aprobación del suministrador", "cumplido"],
      ["dictamen-rac", "Dictamen RAC", "cumplido"],
    ],
    [
      ["exportar-borrador", "Exportar borrador", "pendiente"],
      ["fecha-envio-rac", "Registrar Fecha Envío RAC", "pendiente"],
    ],
    [["validacion-tecnica", "Validación de Datos Técnicos", "cumplido"]],
    [["documento-cierre", "Adjuntar documento de Cierre firmado", "cumplido"]],
    [],
    [],
    [],
  ];
  for (const [i, lista] of LISTAS.entries()) {
    await poner(1005, i + 1);
    const esperada = lista.map(([clave, texto, estado]) => ({ clave, texto, estado }));
    expect(await requisitos(1005), String(i + 1)).toEqual(esperada);
  }
});

it.each([
  ["PC", 1005, "tbdatospc", "cumplido"],
  ["PC_SUB", 1003, "tbdatospcsub", "pendiente"],
  ["CD_CA", 1002, "tbdatoscdca", "cumplido"],
  ["CD_CA_SUB", 1004, "tbdatoscdcasub", "pendiente"],
])(
  "[CON-009/lista-de-requisitos] %s: los calculados siguen a lo guardado, y sin fila quedan pendientes",
  async (_tipo, id, tabla, aprobacion) => {
    const todos = async () => [
      ...(await estados(id, 1)),
      ...(await estados(id, 3)),
      ...(await estados(id, 4)).slice(1),
      ...(await estados(id, 6)),
    ];
    const [si, no] = ["cumplido", "pendiente"];
    await ejecutarSql(`UPDATE condor_legacy.${tabla} SET raccodigo = ' ', racnombre = 'Prueba'`);
    expect(await todos()).toEqual([si, si, aprobacion, no, si]);
    await ejecutarSql(`UPDATE condor_legacy.${tabla} SET raccodigo = 'R-1'`);
    expect(await todos()).toEqual([si, si, aprobacion, si, si]);
    // `/datos` still calculates General without a row, but nobody has saved it.
    await ejecutarSql(`DELETE FROM condor_legacy.${tabla}`);
    expect(await todos()).toEqual([no, no, no, no, no]);
  },
);

it("[CON-009/lista-de-requisitos] con rechazo de Calidad, Desarrollo Técnico no tiene lista y Modificación sí", async () => {
  await poner(1003, 3, "rechazado");
  expect(await requisitos(1003)).toEqual([]);
  await poner(1003, 4, "RECHAZADO");
  expect(await requisitos(1003)).toHaveLength(3);
});

it("[CON-009/lista-de-requisitos] el borrador es el de la última vuelta al RAC abierta o con un Word importado", async () => {
  const borrador = async () => (await estados(1002, 5))[0];
  const vuelta = (ordinal: number, adjunto: number | null, recibida = false, texto = "") =>
    sql`INSERT INTO condor_legacy.tbvalidacionrevision (idsolicitud, ordinal, idadjunto,
      fecharecepcion, comentarios) VALUES (1002, ${ordinal}, ${adjunto},
      ${recibida ? "2026-12-20" : null}, ${texto})`.execute(bd.db);
  expect(await borrador()).toBe("pendiente");
  await vuelta(1, 3, true, "Falta un ensayo");
  expect(await borrador()).toBe("pendiente");
  await vuelta(2, 3);
  await vuelta(3, 0, true);
  expect(await borrador()).toBe("cumplido");
  await vuelta(4, null);
  expect(await borrador()).toBe("pendiente");
  await vuelta(5, 3, true, "IMPORTACIÓN Word desde RAC");
  expect(await borrador()).toBe("cumplido");
  await vuelta(6, 0);
  expect(await borrador()).toBe("pendiente");
});

it("[CON-009/lista-de-requisitos] el cierre solo cuenta con la etapa «Cierre»", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbadjuntos SET idsolicitud = 1001");
  for (const [etapa, esperado] of [
    ["FORMALIZACIÓN", "pendiente"],
    ["Documento Final Firmado", "pendiente"],
    ["cierre", "cumplido"],
  ]) {
    await sql`UPDATE condor_legacy.tbadjuntos SET etapawf = ${etapa}`.execute(bd.db);
    expect(await estados(1001, 7), etapa).toEqual([esperado]);
    expect(await estados(1005, 7)).toEqual(["pendiente"]);
  }
});

it("un tipo desconocido tiene la lista, con lo calculado pendiente", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET tiposolicitud = 'OTRO'");
  expect(await estados(1005, 4)).toEqual(["manual", "pendiente", "pendiente"]);
});

it("da lo mismo a todos los perfiles, viendo como otra persona queda anotado, y no salen textos guardados", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbdatospc SET racnombre = 'centinela'");
  await poner(1005, 4);
  const esperado = { requisitos: await requisitos(1005) };
  const actor = { actor_id_lanzadera: "900001", actor_nombre: "Persona Prueba01", modo: "ver" };
  for (const res of [
    await pedir(1005, { EsUsuarioAdministrador: true }),
    await pedir(1005, { EsUsuarioCalidad: true }),
    await pedir(1005, undefined, { suplantacion: actor }),
  ])
    expect([res.statusCode, res.json()]).toEqual([200, esperado]);
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria`.execute(bd.db);
  const ruta = "/api/solicitudes/1005/requisitos";
  expect(rows).toEqual([{ actor_id: 900001, sujeto_id: 900003, ruta }]);
  expect(lineas.join("")).toContain("requisitos");
  expect(lineas.join("") + JSON.stringify(esperado)).not.toContain("centinela");
});

it("responde a los errores igual que el resumen", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999");
  const sinBd = await buildApp(config(), { logger });
  const NO_ENCONTRADA = "No se ha encontrado la solicitud.";
  for (const [res, estado, error] of [
    [await pedir(9999), 404, NO_ENCONTRADA],
    [await pedir(1001), 404, NO_ENCONTRADA],
    [await pedir("abc"), 400, "El número de solicitud no es válido."],
    [
      await pedir(1001, undefined, {}, sinBd),
      503,
      "Ahora no se pueden consultar las solicitudes porque no hay base de datos.",
    ],
  ] as const)
    expect([res.statusCode, res.json()]).toEqual([estado, { error }]);
  await sinBd.close();
  expect((await app.inject({ url: "/api/solicitudes/1001/requisitos" })).statusCode).toBe(401);
  expect((await pedir(1001, {})).statusCode).toBe(403);
});

it("[CON-009/lista-de-requisitos] Preregistro mira General; Desarrollo Técnico y Revisión, la parte técnica", async () => {
  const tres = async () => [
    ...(await estados(1005, 1)),
    ...(await estados(1005, 3)),
    ...(await estados(1005, 6)),
  ];
  const [si, no] = ["cumplido", "pendiente"];
  await ejecutarSql("UPDATE condor_legacy.tbdatospc SET objetocontrato = ' '");
  expect(await tres()).toEqual([no, si, si]);
  await ejecutarSql(
    "UPDATE condor_legacy.tbdatospc SET objetocontrato = 'Objeto', incidenciaplazo = NULL",
  );
  expect(await tres()).toEqual([si, no, no]);
});

it("[CON-009/lista-de-requisitos] el borrador no mira vueltas de otra solicitud, sin ordinal ni «Importacion» sin tilde", async () => {
  const borrador = async () => (await estados(1002, 5))[0];
  const vuelta = (id: number, ordinal: number | null, adjunto: number, texto: string | null) =>
    sql`INSERT INTO condor_legacy.tbvalidacionrevision (idsolicitud, ordinal, idadjunto,
      fecharecepcion, comentarios) VALUES (${id}, ${ordinal}, ${adjunto},
      ${texto === null ? null : "2026-12-20"}, ${texto})`.execute(bd.db);
  await vuelta(1001, 9, 3, null);
  expect(await borrador()).toBe("pendiente");
  await vuelta(1002, 1, 3, "Importacion Word desde RAC");
  expect(await borrador()).toBe("pendiente");
  await vuelta(1002, 2, 3, null);
  await vuelta(1002, null, 0, null);
  expect(await borrador()).toBe("cumplido");
  // Same ordinal: the last one recorded.
  await vuelta(1002, 2, 0, null);
  expect(await borrador()).toBe("pendiente");
});

it("[CON-009/lista-de-requisitos] una etapa que solo empieza por «Cierre» no cuenta", async () => {
  await ejecutarSql(
    "UPDATE condor_legacy.tbadjuntos SET idsolicitud = 1001, etapawf = 'Cierre anterior'",
  );
  expect(await estados(1001, 7)).toEqual(["pendiente"]);
});

it("los comentarios del RAC no llegan al registro ni a la respuesta, ni siquiera con un 500", async () => {
  await poner(1005, 5);
  await ejecutarSql("UPDATE condor_legacy.tbvalidacionrevision SET comentarios = 'centinela'");
  await ejecutarSql("ALTER TABLE condor_legacy.tbvalidacionrevision RENAME TO otra");
  // The error of the database quotes the stored text.
  await ejecutarSql(`CREATE VIEW condor_legacy.tbvalidacionrevision AS SELECT id, idsolicitud, ordinal,
    idadjunto, now() AS fecharecepcion, comentarios::int::text AS comentarios FROM condor_legacy.otra`);
  const res = await pedir(1005);
  expect(res.statusCode).toBe(500);
  expect(lineas.join("")).toContain("22P02");
  expect(lineas.join("") + res.body).not.toContain("centinela");
});
