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
const MOTIVOS = {
  motivoOtrosDetalle: "motivootrosdetalle",
  incidenciaCoste: "incidenciacoste",
  incidenciaPlazo: "incidenciaplazo",
  impactoClasificacion: "impactoclasificacion",
  cambioAfectaAMaterial: "cambioafectaamaterial",
};
const CASILLAS = {
  motivoCorregirDeficiencias: "motivocorregirdeficiencias",
  motivoMejorarCapacidad: "motivomejorarcapacidad",
  motivoAumentarNacionalizacion: "motivoaumentarnacionalizacion",
  motivoMejorarSeguridad: "motivomejorarseguridad",
  motivoMejorarFiabilidad: "motivomejorarfiabilidad",
  motivoMejorarCosteEficacia: "motivomejorarcosteeficacia",
  motivoOtros: "motivootros",
  incidenciaSeguridad: "incidenciaseguridad",
  incidenciaFiabilidad: "incidenciafiabilidad",
  incidenciaMantenibilidad: "incidenciamantenibilidad",
  incidenciaIntercambiabilidad: "incidenciaintercambiabilidad",
  incidenciaVidaUtilAlmacen: "incidenciavidautilalmacen",
  incidenciaFuncionamientoFuncion: "incidenciafuncionamientofuncion",
};
const APROBACION_PC = {
  firmaOficinaTecnicaNombre: "firmaoficinatecnicanombre",
  firmaRepresentanteNombre: "firmarepsuministradornombre",
};
const APROBACION_SUB = {
  firmaOficinaTecnicaNombre: "firmaoficinatecnicasubsuministradornombre",
  firmaRepresentanteNombre: "firmarepsubsuministradornombre",
};
const RAC_PC = {
  racCodigo: "raccodigo",
  racNombre: "racnombre",
  observacionesRac: "observacionesrac",
};
const RAC_SUB = {
  ...RAC_PC,
  observacionesRacDelegador: "observacionesracdelegador",
  racNombreDelegador: "racnombredelegador",
};
const AUTORIDAD = {
  obsAprobacionAutoridadDiseno: "obsaprobacionautoridaddiseno",
  nombreAutoridadDiseno: "nombreautoridaddiseno",
  decisionFinal: "decisionfinal",
  obsDecisionFinal: "obsdecisionfinal",
  nombreFirmanteFinal: "nombrefirmantefinal",
};
const cadaUno = <T>(campos: object, valor: T): Record<string, T> =>
  Object.fromEntries(Object.keys(campos).map((campo) => [campo, valor]));

/** Checks only this box, or none. */
const marcar = ({ id, tabla }: typeof PC, marcada?: string) => {
  const casillas = Object.values(CASILLAS).map(
    (columna) => sql`${sql.ref(columna)} = ${columna === marcada ? -1 : 0}`,
  );
  return sql`UPDATE ${sql.table(tabla)} SET ${sql.join(casillas)} WHERE idsolicitud = ${id}`.execute(
    bd.db,
  );
};
const OBLIGATORIAS = ["refcontratoinspeccionoficial", "refsuministrador"];

/** Text columns by tab. In Motivos, the values tried are also unknown options. */
const TEXTOS = [
  ["[CON-024/consulta-en-lectura]", PC, "general", { ...GENERAL, ...GENERAL_PC }],
  ["[CON-025/consulta-en-lectura]", PC, "detalle", DETALLE],
  ["[CON-026/consulta-en-lectura]", PC, "motivos", MOTIVOS],
  ["[CON-027/consulta-en-lectura]", PC, "aprobacion", APROBACION_PC],
  ["[CON-028/consulta-en-lectura]", PC, "rac", RAC_PC],
  ["[CON-029/consulta-en-lectura]", PC, "autoridad", AUTORIDAD],
  ["General de PC_SUB:", PC_SUB, "general", { ...GENERAL, ...GENERAL_SUB }],
  ["[CON-033/consulta-en-lectura]", PC_SUB, "detalle", DETALLE],
  ["[CON-034/consulta-en-lectura]", PC_SUB, "motivos", MOTIVOS],
  ["[CON-035/consulta-en-lectura]", PC_SUB, "aprobacion", APROBACION_SUB],
  ["[CON-036/consulta-en-lectura]", PC_SUB, "rac", RAC_SUB],
  ["[CON-037/consulta-en-lectura]", PC_SUB, "autoridad", AUTORIDAD],
] as const;

it.each(TEXTOS)(
  "%s da los textos guardados de la pestaña sin tocar, y distingue vacío de nulo",
  async (_, tipo, pestana, columnas) => {
    await marcar(tipo);
    const casillas = pestana === "motivos" ? cadaUno(CASILLAS, false) : {};
    for (const valorDe of [
      (columna: string) => `<b>${columna}</b>\r\n`,
      () => "",
      (columna: string) => (OBLIGATORIAS.includes(columna) ? "" : null),
    ]) {
      const campos = Object.entries(columnas);
      for (const [, columna] of campos) await guardar(tipo, columna, valorDe(columna));
      const leidos = await datos(tipo.id);
      const esperados = Object.fromEntries(campos.map(([campo, c]) => [campo, valorDe(c)]));
      expect([leidos.guardados, leidos[pestana]]).toEqual([true, { ...casillas, ...esperados }]);
    }
  },
);

it.each([
  ["[CON-026/consulta-en-lectura]", PC],
  ["[CON-034/consulta-en-lectura]", PC_SUB],
] as const)("%s da cada casilla de Motivos de su propia columna", async (_, tipo) => {
  for (const [campo, columna] of Object.entries(CASILLAS)) {
    await marcar(tipo, columna);
    const esperadas = { ...cadaUno(CASILLAS, false), [campo]: true };
    expect((await datos(tipo.id)).motivos).toMatchObject(esperadas);
  }
});

it("sin datos guardados calcula lo mismo que el Access en General, y las demás pestañas van vacías", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes
    SET codexplargo = 'LARGO-412', titulo = 'Título', objetocontrato = 'Objeto'`);
  for (const { tabla } of [PC, PC_SUB]) await ejecutarSql(`DELETE FROM ${tabla}`);
  const comun = {
    guardados: false,
    rechazoCalidad: null,
    detalle: cadaUno(DETALLE, null),
    motivos: { ...cadaUno(CASILLAS, false), ...cadaUno(MOTIVOS, null) },
    aprobacion: cadaUno(APROBACION_PC, null),
    autoridad: cadaUno(AUTORIDAD, null),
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
    rac: cadaUno(RAC_PC, null),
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
    rac: cadaUno(RAC_SUB, null),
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
  // Rejected without comments: the banner has no text, but there is a banner.
  await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes
    SET idestadointerno = 4, revisioncalidadcomentarios = NULL`);
  for (const { id } of [PC, PC_SUB]) expect((await datos(id)).rechazoCalidad).toBe("");
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET revisioncalidadestado = 'APROBADO'");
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

it.each([
  ["PC", PC],
  ["PC_SUB", PC_SUB],
] as const)(
  "los textos de un %s no llegan al registro, ni siquiera con un 500",
  async (_, tipo) => {
    const columnas = TEXTOS.filter((caso) => caso[1] === tipo).flatMap((c) => Object.values(c[3]));
    for (const [i, columna] of columnas.entries()) await guardar(tipo, columna, `centinela-${i}`);
    await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 4,
    revisioncalidadestado = 'RECHAZADO', revisioncalidadcomentarios = 'centinela-rechazo'`);
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const registro = createLogger({
      serviceName: "prueba",
      environment: "test",
      level: "DEBUG",
      stdout: sink,
      stderr: sink,
    });
    const db = createDb<Database>(bd.url, registro);
    const conRegistro = await buildApp(config(), { logger: registro, db });
    const bien = await pedir(tipo.id, undefined, {}, conRegistro);
    expect(new Set(bien.body.match(/centinela-\w+/g)).size).toBe(columnas.length + 1);
    // The message of PostgreSQL quotes the text that it cannot convert.
    await ejecutarSql(`ALTER TABLE ${tipo.tabla} RENAME TO otra`);
    await ejecutarSql("ALTER TABLE condor_legacy.otra RENAME racnombre TO original");
    await ejecutarSql(`CREATE VIEW ${tipo.tabla} AS SELECT *, original::integer AS racnombre
    FROM condor_legacy.otra WHERE idsolicitud = ${tipo.id}`);
    const leer = ejecutarSql(`SELECT racnombre FROM ${tipo.tabla}`);
    await expect(leer).rejects.toThrow("centinela-");
    const mal = await pedir(tipo.id, undefined, {}, conRegistro);
    await conRegistro.close();
    expect([bien.statusCode, mal.statusCode]).toEqual([200, 500]);
    expect(lineas.join("")).toContain("Unhandled error");
    expect(lineas.join("") + mal.body).not.toContain("centinela");
  },
);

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

it("sin datos guardados, limpia los nombres, los ordena por su relación y no cuenta los que están en blanco", async () => {
  await ejecutarSql("DELETE FROM condor_legacy.tbdatospcsub");
  const nombre = async () => (await datos(PC_SUB.id)).general.nombreDir;
  const relaciones = "expedientes_legacy.tbexpedientessuministradores";
  const relacionar = async (filas: string) => {
    await ejecutarSql(`DELETE FROM ${relaciones} WHERE idexpediente = 412`);
    await ejecutarSql(`INSERT INTO ${relaciones} (idexpedientesuministrador, idexpediente,
      idsuministrador, contratistaprincipal, subcontratista) VALUES ${filas}`);
  };
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores
    SET nombre = '  Ñandú prueba  ' WHERE idsuministrador = 4`);
  // In the order of the relation, not of the supplier; «Sí» in any case, and without the other role.
  await relacionar("(90, 412, 4, NULL, 'SÍ'), (91, 412, 3, NULL, 'sí')");
  expect(await nombre()).toBe("UNION TEMPORAL DE EMPRESAS: ÑANDÚ PRUEBA y SUBCONTRATISTA PRUEBA C");
  await relacionar("(90, 412, 4, 'SÍ', 'Sí'), (91, 412, 1, 'sí', NULL)");
  expect(await nombre()).toBe("UNION TEMPORAL DE EMPRESAS: ÑANDÚ PRUEBA y SUMINISTRADOR PRUEBA A");
  // The Access does count a blank name, and shows «UNION TEMPORAL DE EMPRESAS:  y …».
  await relacionar("(90, 412, 4, NULL, 'Sí'), (91, 412, 3, NULL, 'Sí')");
  for (const blanco of ["'  '", "NULL"]) {
    await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores
      SET nombre = ${blanco} WHERE idsuministrador = 4`);
    expect(await nombre()).toBe("SUBCONTRATISTA PRUEBA C");
  }
});

it("el aviso de rechazo no distingue mayúsculas, y un número no válido da 400 también sin base", async () => {
  await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 4,
    revisioncalidadestado = 'Rechazado', revisioncalidadcomentarios = 'Motivo'`);
  for (const { id } of [PC, PC_SUB]) expect((await datos(id)).rechazoCalidad).toBe("Motivo");
  const sinBd = await buildApp(config(), { logger });
  expect((await pedir("abc", undefined, {}, sinBd)).statusCode).toBe(400);
  await sinBd.close();
});
