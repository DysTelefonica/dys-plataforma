import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, leerLibro } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const LISTAS = ["solicitudes", "peticiones"] as const;
type Lista = (typeof LISTAS)[number];

const CABECERAS = {
  solicitudes: [
    "Código",
    "Estado",
    "Tipo",
    "Nemotécnico",
    "Responsable técnico",
    "Responsable de calidad",
  ],
  peticiones: [
    "Expediente",
    "Nemotécnico",
    "Sub-suministrador",
    "Tipo",
    "Resultado",
    "ID Solicitud",
    "Resp. Calidad",
    "Fecha alta",
  ],
};

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[];

function crearApp(conBd = true) {
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    stdout: sink,
    stderr: sink,
  });
  const config = loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });
  return buildApp(config, { logger, db: conBd ? createDb<Database>(bd.url, logger) : undefined });
}
beforeEach(async () => {
  lineas = [];
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await crearApp();
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const admin = () => firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" });
const calidad = () => firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
const tecnico = (cambios = {}) =>
  firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", ...cambios });
const PERFILES = { admin, calidad, tecnico };

const pedir = async (ruta: string, pase = admin(), servidor = app) =>
  servidor.inject({ url: `/api/${ruta}`, headers: { [CABECERA_PASE]: await pase } });

/** The rows of the file, without its headers, which are always the same. */
async function exportar(lista: Lista, consulta = "", pase = admin()): Promise<unknown[][]> {
  const res = await pedir(`${lista}/exportar.xlsx${consulta}`, pase);
  expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
  const { hoja, filas } = await leerLibro(res.rawPayload);
  expect(hoja).toBe(lista === "solicitudes" ? "Solicitudes" : "Peticiones");
  expect(filas[0]).toEqual(CABECERAS[lista]);
  return filas.slice(1);
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);
const insertarSolicitudes = (cuantas: number) =>
  ejecutarSql(`INSERT INTO condor_legacy.tbsolicitudes (idsolicitud, idexpediente, tiposolicitud,
      codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
    SELECT 5000 + n, 412, 'PC', 'PC-PRUEBA-' || n, 1, '2026-01-01', 'Persona Prueba09'
    FROM generate_series(1, ${cuantas}) n`);
const insertarPeticiones = (cuantas: number) =>
  ejecutarSql(`INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente,
      idsuministrador, tipopeticion, resultadoevaluacion, idsolicitud, fechacreacion, usuariocreacion)
    SELECT 5000 + n, 412, 3, 'PCSUB', 'APROBADA', 5000 + n, '2026-01-01', 'Persona Prueba09'
    FROM generate_series(1, ${cuantas}) n`);

it("exporta las solicitudes con las columnas, los textos y el orden de la lista, y el Técnico solo las suyas", async () => {
  const P = "Persona Prueba0";
  const pcSub = "Propuesta de Cambio de subcontratista";
  const cdCa = "Concesión/Desviación";
  const suyas = [
    ["PCSUB-2026-0031", "DESARROLLO TÉCNICO", pcSub, "NEMO-PRUEBA-412", `${P}3`, `${P}2`],
    ["PC-2026-0142", "REGISTRO", "Propuesta de Cambio", "NEMO-PRUEBA-412", `${P}3`, `${P}2`],
    ["CDCA-2026-0089", "VALIDACIÓN", cdCa, "NEMO-PRUEBA-398", `${P}3`, `${P}2`],
    ["CDCA-2026-0074", "Rechazado", cdCa, "NEMO-PRUEBA-398", `${P}3`, `${P}2`],
  ];
  expect(await exportar("solicitudes", "", tecnico())).toEqual(suyas);
  // Nothing that is asked for widens it.
  expect(await exportar("solicitudes", "?soloMias=false&tipo=CD_CA_SUB", tecnico())).toEqual([]);
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  expect(await exportar("solicitudes", "", tecnico({ suplantacion }))).toEqual(suyas);

  const ajenas = [
    [
      "CDCASUB-2026-0019",
      "MODIFICACIÓN",
      `${cdCa} de subcontratista`,
      "NEMO-PRUEBA-210",
      `${P}1`,
      `${P}4`,
    ],
    ["PC-2026-0118", "APROBADA", "Propuesta de Cambio", "NEMO-PRUEBA-305", `${P}4`, `${P}2`],
  ];
  const todas = [suyas[0], ajenas[0], ...suyas.slice(1), ajenas[1]];
  for (const pase of [admin, calidad])
    expect(await exportar("solicitudes", "", pase())).toEqual(todas);
});

it("exporta las peticiones igual que la lista, con número y fecha de verdad, todas para cualquier perfil", async () => {
  const filas = [
    ["412", "SUB-C", "CDCASUB", "Rechazada", "Pendiente", "02", "2026-12-26"],
    ["210", "SUB-D", "CDCASUB", "Aprobada", "Pendiente", "04", "2026-12-22"],
    ["412", "SUB-C", "PCSUB", "Aprobada", 1003, "02", "2026-12-19"],
  ].map(([exp, sub, tipo, resultado, solicitud, persona, alta]) => [
    `EXP-2026-0${exp}`,
    `NEMO-PRUEBA-${exp}`,
    ...[sub, tipo, resultado, solicitud],
    `Persona Prueba${persona}`,
    new Date(`${alta}T00:00:00Z`),
  ]);
  for (const pase of Object.values(PERFILES))
    expect(await exportar("peticiones", "", pase())).toEqual(filas);
});

it("lo que falta va vacío, y los textos propios de la lista se conservan", async () => {
  await ejecutarSql(`UPDATE condor_legacy.tbestados SET nombreestado = ' ' WHERE idestado = 4`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes
    SET nemotecnico = ' ', idresponsablecalidad = NULL WHERE idexpediente = 210`);
  await ejecutarSql(
    `DELETE FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = 210`,
  );
  const tipo = "Concesión/Desviación de subcontratista";
  expect(await exportar("solicitudes", "?tipo=CD_CA_SUB")).toEqual([
    ["CDCASUB-2026-0019", "Desconocido", tipo, null, null, null],
  ]);
  await ejecutarSql(`UPDATE condor_legacy.tbpeticionessub SET idexpediente = 999,
    idsuministrador = 998, resultadoevaluacion = ' otro ' WHERE idpeticionsub = 2`);
  expect(await exportar("peticiones", "?expediente=999")).toEqual([
    [null, null, null, "CDCASUB", "otro", "Pendiente", null, new Date("2026-12-22T00:00:00Z")],
  ]);
});

it.each(["=1+1", "+1", "-1", "@SUM(A1)", '=HYPERLINK("http://x.invalid","x")'])(
  "«%s» sale como texto, nunca como fórmula",
  async (texto) => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = ${texto}
      WHERE idexpediente = 210`.execute(bd.db);
    expect((await exportar("solicitudes", "?tipo=CD_CA_SUB"))[0]?.[3]).toBe(texto);
    expect((await exportar("peticiones", "?expediente=210"))[0]?.[1]).toBe(texto);
  },
);

it.each([
  ["solicitudes", "q=0412%20pcsub"],
  ["solicitudes", "soloPendientes=true"],
  ["solicitudes", "soloMias=true"],
  ["solicitudes", "tipo=CD_CA"],
  ["solicitudes", "estado=3,8"],
  ["solicitudes", "responsableTecnico=900001"],
  ["solicitudes", "responsableCalidad=900004"],
  ["solicitudes", "suministrador=4"],
  ["solicitudes", "tipo=CD_CA&estado=5,8&responsableTecnico=900003&suministrador=2&q=cdca"],
  ["peticiones", "subsuministrador=3"],
  ["peticiones", "expediente=210"],
  ["peticiones", "fechaDesde=2026-12-22"],
  ["peticiones", "fechaHasta=2026-12-22"],
  ["peticiones", "resultado=RECHAZADA"],
  ["peticiones", "vinculacion=VINCULADA"],
  ["peticiones", "responsableCalidad=900004"],
  ["peticiones", "expediente=412&fechaHasta=2026-12-25&resultado=APROBADA"],
] as const)(
  "en %s, «%s» exporta lo mismo que enseña la lista a cada perfil",
  async (lista, filtro) => {
    for (const pase of Object.values(PERFILES)) {
      const { filas } = (await pedir(`${lista}?${filtro}`, pase())).json();
      const clave = lista === "solicitudes" ? "codigo" : "codigoExpediente";
      expect((await exportar(lista, `?${filtro}`, pase())).map((f) => f[0])).toEqual(
        filas.map((f: Record<string, unknown>) => f[clave]),
      );
    }
  },
);

it("exporta todas las páginas, en el orden de la lista, aunque se pida una", async () => {
  await insertarSolicitudes(130);
  await insertarPeticiones(130);
  const nuevas = Array.from({ length: 130 }, (_, i) => 130 - i);
  for (const consulta of ["?q=pc-prueba", "?q=pc-prueba&pagina=2&porPagina=10"])
    expect((await exportar("solicitudes", consulta)).map((f) => f[0])).toEqual(
      nuevas.map((n) => `PC-PRUEBA-${n}`),
    );
  const peticiones = await exportar("peticiones", "?fechaHasta=2026-01-01&pagina=3&porPagina=5");
  expect(peticiones.map((f) => f[5])).toEqual(nuevas.map((n) => 5000 + n));
});

it("admite 10.000 filas; con una más responde 400 y pide acotar, también si se pide una página", async () => {
  await insertarSolicitudes(9_994);
  await insertarPeticiones(9_997);
  for (const lista of LISTAS) expect(await exportar(lista)).toHaveLength(10_000);
  await ejecutarSql(`INSERT INTO condor_legacy.tbsolicitudes (idsolicitud, idexpediente, tiposolicitud,
      codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
    VALUES (90001, 412, 'PC', 'PC-PRUEBA-X', 1, '2026-01-01', 'Persona Prueba09')`);
  await ejecutarSql(`INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente,
      idsuministrador, tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion)
    VALUES (90001, 412, 3, 'PCSUB', 'APROBADA', '2026-01-01', 'Persona Prueba09')`);
  for (const lista of LISTAS)
    for (const consulta of ["", "?pagina=2&porPagina=10"]) {
      const res = await pedir(`${lista}/exportar.xlsx${consulta}`);
      const error = `La exportación admite como máximo 10.000 ${lista} y hay 10.001 con estos filtros. Acote la búsqueda.`;
      expect([res.statusCode, res.json()]).toEqual([400, { error }]);
      expect(res.headers["content-disposition"]).toBeUndefined();
    }
  expect(await exportar("solicitudes", "?tipo=CD_CA")).toHaveLength(2);
});

it("se descarga con su nombre y su fecha, y el registro solo anota cuántas filas son", async () => {
  for (const [lista, consulta, total] of [
    ["solicitudes", "?q=prueba-412", 2],
    ["peticiones", "?expediente=412", 2],
  ] as const) {
    lineas = [];
    const res = await pedir(`${lista}/exportar.xlsx${consulta}`);
    expect(res.headers).toMatchObject({
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
    const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="${lista}-condor-${hoy.replaceAll("-", "")}.xlsx"`,
    );
    const auditadas = lineas.map((l) => JSON.parse(l)).filter((l) => l.event?.category === "audit");
    expect(auditadas).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({
      event: { action: `condor.${lista}.export_xlsx`, outcome: "success" },
      details: { row_count: total },
      user: { id: "900001" },
    });
    expect(lineas.join("")).not.toMatch(/prueba-412|expediente=|Persona/i);
  }
});

it("responde a los errores como la lista, sin dar ningún fichero", async () => {
  const sinBd = await crearApp(false);
  const sinPermisos = () => firmarPase(claves, {});
  for (const lista of LISTAS) {
    const igual = async (
      consulta: string,
      estado: number,
      pase: () => Promise<string>,
      s = app,
    ) => {
      const deLaLista = await pedir(`${lista}${consulta}`, pase(), s);
      const res = await pedir(`${lista}/exportar.xlsx${consulta}`, pase(), s);
      expect([res.statusCode, res.json()]).toEqual([estado, deLaLista.json()]);
      expect(res.headers["content-disposition"]).toBeUndefined();
    };
    for (const consulta of ["?otro=1", "?responsableCalidad=x", "?pagina=0", "?porPagina=101"])
      await igual(consulta, 400, admin);
    await igual("", 403, sinPermisos);
    await igual("", 503, admin, sinBd);
    expect((await app.inject({ url: `/api/${lista}/exportar.xlsx` })).statusCode).toBe(401);
  }
  const alReves = "peticiones/exportar.xlsx?fechaDesde=2026-12-23&fechaHasta=2026-12-22";
  expect((await pedir(alReves)).json()).toEqual({
    error: "La fecha desde del filtro no puede ser posterior a la fecha hasta.",
  });
  await sinBd.close();
});
