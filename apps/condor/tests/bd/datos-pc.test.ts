import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { DatosSolicitud } from "../../src/shared/datos-solicitud.js";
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

const pedir = async (
  id: number | string,
  permisos: Record<string, boolean> = { EsUsuarioTecnico: true },
  extra: Record<string, unknown> = {},
  servidor = app,
) =>
  servidor.inject({
    url: `/api/solicitudes/${id}/datos`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003", ...extra }) },
  });

async function datos(id: number): Promise<DatosSolicitud> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

/** Two solicitudes of the seed, both in the expediente 412. */
const PC = { id: 1001, tabla: "condor_legacy.tbdatospc" };
const PC_SUB = { id: 1003, tabla: "condor_legacy.tbdatospcsub" };
const guardar = ({ id, tabla }: typeof PC, columna: string, valor: string | null) =>
  sql`UPDATE ${sql.table(tabla)} SET ${sql.ref(columna)} = ${valor} WHERE idsolicitud = ${id}`.execute(
    bd.db,
  );

/** Column of each field. */
const GENERAL = {
  refContratoInspeccionOficial: "refcontratoinspeccionoficial",
  denominacionContrato: "denominacioncontrato",
  objetoContrato: "objetocontrato",
};
const GENERAL_PC = { referencia: "refsuministrador", nombreDir: "suministradornombredir" };
const GENERAL_SUB = { referencia: "refsubsuministrador", nombreDir: "subsuministradornombredir" };
const DETALLE = {
  descripcionMaterialAfectado: "descripcionmaterialafectado",
  numPlanoEspecificacion: "numplanoespecificacion",
  descripcionPropuestaCambio: "descripcionpropuestacambio",
};
const OBLIGATORIAS = ["refcontratoinspeccionoficial", "refsuministrador"];

it.each([
  ["[CON-024/consulta-en-lectura]", PC, "general", { ...GENERAL, ...GENERAL_PC }],
  ["[CON-025/consulta-en-lectura]", PC, "detalle", DETALLE],
  ["General de PC_SUB:", PC_SUB, "general", { ...GENERAL, ...GENERAL_SUB }],
  ["[CON-033/consulta-en-lectura]", PC_SUB, "detalle", DETALLE],
] as const)(
  "%s da los textos guardados de la pestaña sin tocar, y distingue vacío de nulo",
  async (_, tipo, pestana, columnas) => {
    for (const valorDe of [
      (columna: string) => `<b>${columna}</b>\r\n`,
      () => "",
      (columna: string) => (OBLIGATORIAS.includes(columna) ? "" : null),
    ]) {
      const campos = Object.entries(columnas);
      for (const [, columna] of campos) await guardar(tipo, columna, valorDe(columna));
      const leidos = await datos(tipo.id);
      const esperados = Object.fromEntries(campos.map(([campo, c]) => [campo, valorDe(c)]));
      expect([leidos.guardados, leidos[pestana]]).toEqual([true, esperados]);
    }
  },
);

it("sin datos guardados calcula lo mismo que el Access en General, y Detalle va vacío", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes
    SET codexplargo = 'LARGO-412', titulo = 'Título', objetocontrato = 'Objeto'`);
  for (const { tabla } of [PC, PC_SUB]) await ejecutarSql(`DELETE FROM ${tabla}`);
  const comun = {
    guardados: false,
    rechazoCalidad: null,
    detalle: Object.fromEntries(Object.keys(DETALLE).map((campo) => [campo, null])),
  };
  expect(await datos(PC.id)).toEqual({
    ...comun,
    tipo: "PC",
    pestanaInicial: "general",
    general: {
      refContratoInspeccionOficial: "LARGO-412",
      referencia: "PC-2026-0142",
      denominacionContrato: null,
      nombreDir: null,
      objetoContrato: null,
    },
  });
  expect(await datos(PC_SUB.id)).toEqual({
    ...comun,
    tipo: "PC_SUB",
    pestanaInicial: "detalle",
    general: {
      refContratoInspeccionOficial: "LARGO-412",
      referencia: "PCSUB-2026-0031",
      denominacionContrato: "Título",
      nombreDir: "SUBCONTRATISTA PRUEBA C",
      objetoContrato: "Objeto",
    },
  });
});

it("sin datos guardados, el nombre de PC_SUB es el de los subcontratistas o, si no hay, el de los principales", async () => {
  await ejecutarSql("DELETE FROM condor_legacy.tbdatospcsub");
  const nombre = async () => (await datos(PC_SUB.id)).general.nombreDir;
  const relaciones = "expedientes_legacy.tbexpedientessuministradores";
  await ejecutarSql(`INSERT INTO ${relaciones}
    (idexpediente, idsuministrador, contratistaprincipal, subcontratista) VALUES (412, 4, 'No', 'Sí')`);
  const union = "UNION TEMPORAL DE EMPRESAS:";
  expect(await nombre()).toBe(`${union} SUBCONTRATISTA PRUEBA C y SUBCONTRATISTA PRUEBA D`);
  // With both roles, the Access only counts it as main contractor.
  await ejecutarSql(
    `UPDATE ${relaciones} SET contratistaprincipal = 'Sí' WHERE idsuministrador = 4`,
  );
  expect(await nombre()).toBe("SUBCONTRATISTA PRUEBA C");
  await ejecutarSql(`DELETE FROM ${relaciones} WHERE idsuministrador = 3`);
  expect(await nombre()).toBe(`${union} SUMINISTRADOR PRUEBA A y SUBCONTRATISTA PRUEBA D`);
  await ejecutarSql(`DELETE FROM ${relaciones}`);
  expect(await nombre()).toBeNull();
});

it("con varias filas de datos da la primera, como el Access", async () => {
  await ejecutarSql(`INSERT INTO condor_legacy.tbdatospc
    (iddatospc, idsolicitud, refcontratoinspeccionoficial, refsuministrador)
    VALUES (90, 1001, 'última', ''), (-1, 1001, 'primera', '')`);
  expect((await datos(1001)).general.refContratoInspeccionOficial).toBe("primera");
});

it("abre la pestaña de cada estado, y solo en Modificación da los comentarios del rechazo", async () => {
  const orden =
    "general general detalle detalle aprobacion rac autoridad autoridad general general";
  for (const [i, pestanaInicial] of orden.split(" ").entries()) {
    await sql`UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${i + 1},
      revisioncalidadestado = 'RECHAZADO', revisioncalidadcomentarios = 'Motivo'`.execute(bd.db);
    const rechazoCalidad = i + 1 === 4 ? "Motivo" : null;
    for (const { id } of [PC, PC_SUB])
      expect(await datos(id)).toMatchObject({ pestanaInicial, rechazoCalidad });
  }
  await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes
    SET idestadointerno = 4, revisioncalidadestado = 'APROBADO'`);
  expect((await datos(1001)).rechazoCalidad).toBeNull();
});

it("da lo mismo a todos los perfiles, y viendo como otra persona queda anotado", async () => {
  for (const { id } of [PC, PC_SUB]) {
    const esperado = await datos(id);
    for (const perfil of ["EsUsuarioAdministrador", "EsUsuarioCalidad"]) {
      const res = await pedir(id, { [perfil]: true });
      expect([res.statusCode, res.json()]).toEqual([200, esperado]);
    }
  }
  const actor = { actor_id_lanzadera: "900001", actor_nombre: "Persona Prueba01", modo: "ver" };
  expect((await pedir(1001, undefined, { suplantacion: actor })).statusCode).toBe(200);
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria`.execute(bd.db);
  expect(rows).toEqual([
    { actor_id: 900001, sujeto_id: 900003, ruta: "/api/solicitudes/1001/datos" },
  ]);
});

it("responde 501 a los tipos que todavía no tiene, y a los errores igual que el resumen", async () => {
  const sinTipo =
    "Los datos específicos de este tipo de solicitud todavía no se pueden consultar en la web.";
  for (const id of [1002, 1004]) {
    const res = await pedir(id);
    expect([res.statusCode, res.json()]).toEqual([501, { error: sinTipo }]);
  }
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999");
  const noEncontrada = { error: "No se ha encontrado la solicitud." };
  for (const id of [9999, 1001]) expect((await pedir(id)).json()).toEqual(noEncontrada);
  expect((await pedir(9999)).statusCode).toBe(404);
  const noValida = await pedir("abc");
  const error = "El número de solicitud no es válido.";
  expect([noValida.statusCode, noValida.json()]).toEqual([400, { error }]);
  expect((await app.inject({ url: "/api/solicitudes/1001/datos" })).statusCode).toBe(401);
  expect((await pedir(1001, {})).statusCode).toBe(403);
  const sinBd = await buildApp(config(), { logger });
  expect((await pedir(1001, undefined, {}, sinBd)).statusCode).toBe(503);
  await sinBd.close();
});
