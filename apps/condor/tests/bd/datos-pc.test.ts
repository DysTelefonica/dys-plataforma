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
const config = (DIRECCION_UTE?: string) =>
  loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), DIRECCION_UTE });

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
const conDireccion: FastifyInstance[] = [];
afterEach(async () => {
  // Before the database: it waits up to 5 s for connections still open.
  await Promise.all(conDireccion.splice(0).map((servidor) => servidor.close()));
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

async function datos(id: number): Promise<DatosSolicitud & { general: Record<string, unknown> }> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

/** Two solicitudes of the seed, both in the expediente 412. */
const PC = { id: 1001, tabla: "condor_legacy.tbdatospc" };
const PC_SUB = { id: 1003, tabla: "condor_legacy.tbdatospcsub" };
const CDCA = { id: 1002, tabla: "condor_legacy.tbdatoscdca" };
const CDCA_SUB = { id: 1004, tabla: "condor_legacy.tbdatoscdcasub" };
const TIPOS = [PC, PC_SUB, CDCA, CDCA_SUB];
const esCdca = (tipo: typeof PC) => tipo === CDCA || tipo === CDCA_SUB;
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
/** In CD_CA and CD_CA_SUB, each field is called like its column. */
const iguales = (campos: string) =>
  Object.fromEntries(campos.split(" ").map((campo) => [campo, campo.toLowerCase()]));
const GENERAL_CDCA = iguales(
  "numContrato refSuministrador suministradorNombreDir refDesviacionesPrevias",
);
const GENERAL_CDCA_SUB = iguales(
  "refSuministrador refSubsuministrador suministradorPrincipalNombreDir subsuministradorNombreDir refDesviacionesPrevias",
);
const DETALLE_CDCA = iguales(
  "identificacionMaterial numPlanoEspecificacion cantidadPeriodo numSerieLote causaNc descripcionImpactoNc",
);
const MOTIVOS_CDCA = iguales(
  "impactoCoste clasificacionNc identificacionAutoridadDiseno efectoFechaEntrega",
);
const CASILLAS_CDCA = iguales(
  "afectaPrestaciones afectaSeguridad afectaFiabilidad afectaVidaUtil afectaMedioambiente afectaIntercambiabilidad afectaMantenibilidad afectaApariencia afectaOtros",
);
/** Signature that decides each calculated «Aplica». */
const APLICA = {
  aplicaRespProduccion: "firmaaprobacionrespproduccionnombre",
  aplicaRespDisenio: "firmaaprobacionrespdisenionombre",
  aplicaRepresentanteSum: "firmaaprobacionrepresentantesumnombre",
};
const APROBACION_CDCA = iguales(
  "firmaAprobacionRespIngenieriaNombre firmaAprobacionRespCalidadNombre firmaAprobacionRespProduccionNombre firmaAprobacionRespDisenioNombre firmaAprobacionRepresentanteSumNombre",
);
const AUTORIDAD_CDCA = iguales("decisionFinal observacionesFinales nombreFirmanteFinal");
const cadaUno = <T>(campos: object, valor: T): Record<string, T> =>
  Object.fromEntries(Object.keys(campos).map((campo) => [campo, valor]));
const casillasDe = (tipo: typeof PC) => (esCdca(tipo) ? CASILLAS_CDCA : CASILLAS);

/** What goes with the texts of each tab, with its boxes unchecked. */
function resto(tipo: typeof PC, pestana: string, conTexto: boolean): Record<string, unknown> {
  if (pestana === "motivos") {
    const autoridad = esCdca(tipo) ? { esAutoridadDiseno: conTexto ? false : null } : {};
    return { ...cadaUno(casillasDe(tipo), false), ...autoridad };
  }
  if (!esCdca(tipo)) return {};
  if (pestana === "general") return { requiereModificacionContrato: false };
  return pestana === "aprobacion" ? cadaUno(APLICA, conTexto) : {};
}

/** Checks only this box, or none. */
const marcar = (tipo: typeof PC, marcada?: string) => {
  const { id, tabla } = tipo;
  const casillas = Object.values(casillasDe(tipo)).map(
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
  ["[CON-032/consulta-en-lectura]", PC_SUB, "general", { ...GENERAL, ...GENERAL_SUB }],
  ["[CON-033/consulta-en-lectura]", PC_SUB, "detalle", DETALLE],
  ["[CON-034/consulta-en-lectura]", PC_SUB, "motivos", MOTIVOS],
  ["[CON-035/consulta-en-lectura]", PC_SUB, "aprobacion", APROBACION_SUB],
  ["[CON-036/consulta-en-lectura]", PC_SUB, "rac", RAC_SUB],
  ["[CON-037/consulta-en-lectura]", PC_SUB, "autoridad", AUTORIDAD],
  ["[CON-039/consulta-en-lectura]", CDCA, "general", GENERAL_CDCA],
  ["[CON-040/consulta-en-lectura]", CDCA, "detalle", DETALLE_CDCA],
  ["[CON-041/consulta-en-lectura]", CDCA, "motivos", MOTIVOS_CDCA],
  ["[CON-042/consulta-en-lectura]", CDCA, "aprobacion", APROBACION_CDCA],
  ["[CON-043/consulta-en-lectura]", CDCA, "rac", RAC_PC],
  ["[CON-044/consulta-en-lectura]", CDCA, "autoridad", AUTORIDAD_CDCA],
  ["[CON-046/consulta-en-lectura]", CDCA_SUB, "general", GENERAL_CDCA_SUB],
  ["[CON-047/consulta-en-lectura]", CDCA_SUB, "detalle", DETALLE_CDCA],
  ["[CON-048/consulta-en-lectura]", CDCA_SUB, "motivos", MOTIVOS_CDCA],
  ["[CON-049/consulta-en-lectura]", CDCA_SUB, "aprobacion", APROBACION_CDCA],
  ["[CON-050/consulta-en-lectura]", CDCA_SUB, "rac", RAC_SUB],
  ["[CON-051/consulta-en-lectura]", CDCA_SUB, "autoridad", AUTORIDAD_CDCA],
] as const;

it.each(TEXTOS)(
  "%s da los textos guardados de la pestaña sin tocar, y distingue vacío de nulo",
  async (_, tipo, pestana, columnas) => {
    await marcar(tipo);
    for (const valorDe of [
      (columna: string) => `<b>${columna}</b>\r\n`,
      () => "",
      (columna: string) => (OBLIGATORIAS.includes(columna) ? "" : null),
    ]) {
      const campos = Object.entries(columnas);
      for (const [, columna] of campos) await guardar(tipo, columna, valorDe(columna));
      const leidos = await datos(tipo.id);
      const esperados = Object.fromEntries(campos.map(([campo, c]) => [campo, valorDe(c)]));
      const demas = resto(tipo, pestana, Boolean(valorDe("")));
      expect([leidos.guardados, leidos[pestana]]).toEqual([true, { ...demas, ...esperados }]);
    }
  },
);

it.each([
  ["[CON-026/consulta-en-lectura]", PC],
  ["[CON-034/consulta-en-lectura]", PC_SUB],
  ["[CON-041/consulta-en-lectura]", CDCA],
  ["[CON-048/consulta-en-lectura]", CDCA_SUB],
] as const)("%s da cada casilla de Motivos de su propia columna", async (_, tipo) => {
  for (const [campo, columna] of Object.entries(casillasDe(tipo))) {
    await marcar(tipo, columna);
    const esperadas = { ...cadaUno(casillasDe(tipo), false), [campo]: true };
    expect((await datos(tipo.id)).motivos).toMatchObject(esperadas);
  }
});

it.each([
  ["CD_CA", CDCA, "essuministradorad"],
  ["CD_CA_SUB", CDCA_SUB, "essubsuministradorad"],
] as const)(
  "un %s da sus dos respuestas de Sí o No de su propia columna",
  async (_, tipo, autoridad) => {
    await guardar(tipo, "impactocoste", "NO VARIARÁ");
    for (const contrato of [-1, 0]) {
      const diseno = contrato === -1 ? 0 : -1;
      await ejecutarSql(`UPDATE ${tipo.tabla}
      SET requieremodificacioncontrato = ${contrato}, ${autoridad} = ${diseno}`);
      expect(await datos(tipo.id)).toMatchObject({
        general: { requiereModificacionContrato: contrato === -1 },
        motivos: { esAutoridadDiseno: diseno === -1 },
      });
    }
    // With no cost, Motivos was never saved: the stored value is not an answer.
    await guardar(tipo, "impactocoste", "");
    expect((await datos(tipo.id)).motivos).toMatchObject({ esAutoridadDiseno: null });
  },
);

it("en CD_CA y CD_CA_SUB, cada «Aplica» es Sí solo si su propia firma tiene nombre", async () => {
  for (const tipo of [CDCA, CDCA_SUB]) {
    for (const [campo, columna] of Object.entries(APLICA)) {
      for (const otra of Object.values(APROBACION_CDCA)) await guardar(tipo, otra, "  ");
      await guardar(tipo, columna, "Persona Prueba09");
      const esperadas = { ...cadaUno(APLICA, false), [campo]: true };
      expect((await datos(tipo.id)).aprobacion).toMatchObject(esperadas);
    }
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

it("sin datos guardados, CD_CA y CD_CA_SUB solo calculan valores en General", async () => {
  await ejecutarSql("UPDATE expedientes_legacy.tbexpedientes SET codexplargo = 'LARGO'");
  for (const { tabla } of [CDCA, CDCA_SUB]) await ejecutarSql(`DELETE FROM ${tabla}`);
  const calculados = {
    [CDCA.id]: {
      numContrato: "LARGO",
      refSuministrador: "CDCA-2026-0089",
      suministradorNombreDir: "SUMINISTRADOR PRUEBA B",
    },
    [CDCA_SUB.id]: {
      refSubsuministrador: "CDCASUB-2026-0019",
      suministradorPrincipalNombreDir: "SUBCONTRATISTA PRUEBA D",
      subsuministradorNombreDir: "SUBCONTRATISTA PRUEBA D",
    },
  };
  for (const [, tipo, pestana, columnas] of TEXTOS) {
    if (!esCdca(tipo)) continue;
    const vacia = { ...resto(tipo, pestana, false), ...cadaUno(columnas, null) };
    const esperada = pestana === "general" ? { ...vacia, ...calculados[tipo.id] } : vacia;
    const leidos = await datos(tipo.id);
    expect([leidos.guardados, leidos[pestana]]).toEqual([false, esperada]);
  }
});

it("sin datos guardados, CD_CA da los subcontratistas antes que los principales, y CD_CA_SUB los dos", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 412");
  for (const { tabla } of [CDCA, CDCA_SUB]) await ejecutarSql(`DELETE FROM ${tabla}`);
  const [principal, sub] = ["SUMINISTRADOR PRUEBA A", "SUBCONTRATISTA PRUEBA C"];
  expect((await datos(CDCA.id)).general.suministradorNombreDir).toBe(sub);
  expect((await datos(CDCA_SUB.id)).general).toMatchObject({
    suministradorPrincipalNombreDir: principal,
    subsuministradorNombreDir: sub,
  });
  await ejecutarSql(`DELETE FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idsuministrador = 3`);
  expect((await datos(CDCA_SUB.id)).general.subsuministradorNombreDir).toBe(principal);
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

/** Characters with a meaning in SQL, `format` or a JavaScript replacement. */
const DIRECCION = "Calle Inventada 5 (bajo) 'A' \"B\" 100% %s $1 $& \\1, 00000 Ciudad Prueba";

async function crearConDireccion(direccion: string, registro = logger) {
  const db = createDb<Database>(bd.url, registro);
  const servidor = await buildApp(config(direccion), { logger: registro, db });
  conDireccion.push(servidor);
  return servidor;
}

/** The four types in the expediente 412, without stored data. */
async function quitarDatos() {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 412");
  for (const { tabla } of TIPOS) await ejecutarSql(`DELETE FROM ${tabla}`);
}

/** Calculated company names of the four types. */
async function empresas(servidor: FastifyInstance) {
  const general = async ({ id }: typeof PC) => {
    const res = await pedir(id, undefined, {}, servidor);
    expect([res.statusCode, res.json().guardados], res.body).toEqual([200, false]);
    return res.json().general;
  };
  const cdcaSub = await general(CDCA_SUB);
  return {
    pc: (await general(PC)).nombreDir,
    pcSub: (await general(PC_SUB)).nombreDir,
    cdca: (await general(CDCA)).suministradorNombreDir,
    cdcaSubPrincipal: cdcaSub.suministradorPrincipalNombreDir,
    cdcaSubSub: cdcaSub.subsuministradorNombreDir,
  };
}

it.each([
  ["Sí", true],
  ["SÍ", true],
  ["sí", true],
  ["No", false],
  ["", false],
  [null, false],
])(
  "[CON-032/consulta-en-lectura] [CON-039/consulta-en-lectura] [CON-046/consulta-en-lectura] sin datos guardados y con contratista principal %j, añade la dirección donde el Access",
  async (valor, somosPrincipal) => {
    await quitarDatos();
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET contratistaprincipal = ${valor}`.execute(bd.db);
    const [principal, sub] = ["SUMINISTRADOR PRUEBA A", "SUBCONTRATISTA PRUEBA C"];
    const sinDireccion = {
      pc: null,
      pcSub: sub,
      cdca: sub,
      cdcaSubPrincipal: principal,
      cdcaSubSub: sub,
    };
    // Neither without the setting nor with a blank one is the address of the supplier used instead.
    await ejecutarSql("UPDATE expedientes_legacy.tbsuministradores SET direccion = 'Ajena'");
    expect(await empresas(app)).toEqual(sinDireccion);
    expect(await empresas(await crearConDireccion("  "))).toEqual(sinDireccion);
    const subConDireccion = `${sub} (${DIRECCION})`;
    expect(await empresas(await crearConDireccion(DIRECCION))).toEqual({
      pc: null,
      pcSub: somosPrincipal ? sub : subConDireccion,
      cdca: subConDireccion,
      cdcaSubPrincipal: somosPrincipal ? `${principal} (${DIRECCION})` : principal,
      cdcaSubSub: somosPrincipal ? sub : subConDireccion,
    });
  },
);

it("la dirección va una vez tras varias empresas, en un solo campo si los dos coinciden, y no va sin empresas", async () => {
  await quitarDatos();
  const relaciones = "expedientes_legacy.tbexpedientessuministradores";
  const servidor = await crearConDireccion(DIRECCION);
  await ejecutarSql(`DELETE FROM ${relaciones} WHERE idsuministrador NOT IN (3, 4)`);
  await ejecutarSql(`UPDATE ${relaciones} SET idexpediente = 412`);
  // Without main contractors, the Access shows the sub-suppliers in both fields of CD_CA_SUB.
  const union = "UNION TEMPORAL DE EMPRESAS: SUBCONTRATISTA PRUEBA C y SUBCONTRATISTA PRUEBA D";
  const conDireccion = `${union} (${DIRECCION})`;
  expect(await empresas(servidor)).toEqual({
    pc: null,
    pcSub: conDireccion,
    cdca: conDireccion,
    cdcaSubPrincipal: union,
    cdcaSubSub: conDireccion,
  });
  await ejecutarSql("UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = 'Sí'");
  expect(await empresas(servidor)).toMatchObject({
    pcSub: union,
    cdcaSubPrincipal: conDireccion,
    cdcaSubSub: union,
  });
  await ejecutarSql(`DELETE FROM ${relaciones}`);
  const ninguna = { pc: null, pcSub: null, cdca: null, cdcaSubPrincipal: null, cdcaSubSub: null };
  expect(await empresas(servidor)).toEqual(ninguna);
  await ejecutarSql("UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = NULL");
  expect(await empresas(servidor)).toEqual(ninguna);
});

it("la dirección no toca los datos guardados ni cumple ningún requisito", async () => {
  const servidor = await crearConDireccion(DIRECCION);
  const nombres = [
    [PC, "suministradornombredir"],
    [PC_SUB, "subsuministradornombredir"],
    [CDCA, "suministradornombredir"],
    [CDCA_SUB, "suministradorprincipalnombredir"],
    [CDCA_SUB, "subsuministradornombredir"],
  ] as const;
  for (const valor of ["Empresa Guardada", "", null]) {
    for (const [tipo, columna] of nombres) await guardar(tipo, columna, valor);
    for (const { id } of TIPOS) {
      const res = await pedir(id, undefined, {}, servidor);
      expect(res.json()).toEqual(await datos(id));
      expect(res.body).not.toContain("Inventada");
    }
  }
  await quitarDatos();
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 1");
  for (const { id } of TIPOS) {
    const url = `/api/solicitudes/${id}/requisitos`;
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };
    const { requisitos } = (await servidor.inject({ url, headers })).json();
    expect(requisitos).toMatchObject([{ clave: "datos-generales", estado: "pendiente" }]);
  }
});

it("la dirección no llega al registro, ni siquiera con un 500", async () => {
  await quitarDatos();
  const lineas: string[] = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const opciones = { serviceName: "prueba", environment: "test", stdout: sink, stderr: sink };
  const servidor = await crearConDireccion(
    DIRECCION,
    createLogger({ ...opciones, level: "DEBUG" }),
  );
  expect((await empresas(servidor)).cdca).toContain("Inventada");
  await ejecutarSql("ALTER TABLE expedientes_legacy.tbsuministradores RENAME TO otra");
  for (const { id } of [PC_SUB, CDCA, CDCA_SUB]) {
    const res = await pedir(id, undefined, {}, servidor);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("Inventada");
  }
  expect(lineas.join("")).toContain("Unhandled error");
  expect(lineas.join("")).not.toContain("Inventada");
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
    for (const { id } of TIPOS)
      expect(await datos(id)).toMatchObject({ pestanaInicial, rechazoCalidad });
  }
  // Rejected without comments: the banner has no text, but there is a banner.
  await ejecutarSql(`UPDATE condor_legacy.tbsolicitudes
    SET idestadointerno = 4, revisioncalidadcomentarios = NULL`);
  for (const { id } of TIPOS) expect((await datos(id)).rechazoCalidad).toBe("");
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET revisioncalidadestado = 'APROBADO'");
  expect((await datos(1001)).rechazoCalidad).toBeNull();
});

it("da lo mismo a todos los perfiles, y viendo como otra persona queda anotado", async () => {
  for (const { id } of TIPOS) {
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
  ["CD_CA", CDCA],
  ["CD_CA_SUB", CDCA_SUB],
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

it("responde a los errores igual que el resumen", async () => {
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

it("dice que un tipo desconocido no tiene datos específicos", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET tiposolicitud = 'OTRO'");
  const res = await pedir(PC.id);
  const error = "No hay datos específicos para este tipo de solicitud.";
  expect([res.statusCode, res.json()]).toEqual([404, { error }]);
});

it("con varias filas de datos, CD_CA y CD_CA_SUB dan la primera de su solicitud, como el Access", async () => {
  for (const [{ id, tabla }, clave] of [
    [CDCA, "iddatoscdca"],
    [CDCA_SUB, "iddatoscdcasub"],
  ] as const) {
    // The lowest one belongs to another solicitud.
    await ejecutarSql(`INSERT INTO ${tabla} (${clave}, idsolicitud, causanc)
      VALUES (90, ${id}, 'última'), (-1, ${id}, 'primera'), (-2, 1001, 'ajena')`);
    expect((await datos(id)).detalle).toMatchObject({ causaNc: "primera" });
  }
});

it("la dirección solo sale por `/datos`, y solo en los nombres de empresa calculados", async () => {
  await quitarDatos();
  const servidor = await crearConDireccion(DIRECCION);
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" }),
  };
  const deSolicitud = TIPOS.flatMap(({ id }) =>
    ["", "/requisitos", "/historial", "/adjuntos", "/cambios-rechazo"].map(
      (ruta) => `/api/solicitudes/${id}${ruta}`,
    ),
  );
  for (const url of [
    "/api/healthz",
    "/api/me",
    "/api/solicitudes",
    "/api/solicitudes/opciones",
    "/api/peticiones",
    "/api/peticiones/1",
    "/api/expedientes",
    "/api/expedientes/412",
    ...deSolicitud,
  ]) {
    const res = await servidor.inject({ url, headers });
    expect(res.statusCode, url).toBe(200);
    expect(res.body, url).not.toContain("Inventada");
  }
  for (const { id } of TIPOS) {
    const conAjuste = (await pedir(id, undefined, {}, servidor)).json();
    for (const [campo, valor] of Object.entries(conAjuste.general))
      if (campo.endsWith("ombreDir") && typeof valor === "string")
        conAjuste.general[campo] = valor.replace(` (${DIRECCION})`, "");
    expect(conAjuste).toEqual(await datos(id));
  }
});
