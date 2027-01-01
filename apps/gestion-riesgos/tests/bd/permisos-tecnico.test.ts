import { NINGUN_PERMISO } from "@dys/identidad";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { SIN_AUTORIZACION_PROYECTO } from "../../src/server/ediciones-escritura-logica.js";
import { ERROR_SIN_PERMISO_RIESGO } from "../../src/server/riesgos-escritura.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* A Técnico writes only where responsible of the expediente. */

const { tecnico1, tecnico2, calidad1, calidad2 } = REPARTO_PROPIO;
const RESPONSABLE = { sub: String(tecnico1.id), nombre: tecnico1.nombre };
const AJENO = { sub: "999", nombre: "Persona Prueba99" };
/** Named in `cadenanombreautorizados`, but not among the responsibles of the expediente. */
const SOLO_EN_CADENA = { sub: "998", nombre: "Persona Prueba98" };
const suplantado = (modo: "ver" | "actuar") => ({
  ...RESPONSABLE,
  suplantacion: { actor_id_lanzadera: "9", actor_nombre: "Persona Prueba09", modo },
});

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectos
    SET cadenanombreautorizados = cadenanombreautorizados || ${`;${SOLO_EN_CADENA.nombre}`}
  `.execute(bd.db);
  claves = await crearClaves();
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger: createLogger({ serviceName: "prueba", environment: "test", enabled: false }),
    db: restringida.db,
  });
});

afterEach(async () => {
  await app.close();
  await restringida.retirarRol();
  await bd.cerrar();
});

type Metodo = "DELETE" | "GET" | "PATCH" | "POST" | "PUT";

const pedir = async (
  persona: Record<string, unknown>,
  method: Metodo,
  url: string,
  payload?: object,
) =>
  app.inject({
    method,
    url,
    payload,
    headers: {
      [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioTecnico: true }, persona),
      "sec-fetch-site": "same-origin",
      "x-confirmar-actuar": "1",
    },
  });

const OPCIONES = "/api/gestiones/1/riesgos/opciones";
const FIRMAS = {
  elaborado: tecnico1.nombre,
  revisado: calidad1.nombre,
  aprobado: calidad2.nombre,
};
const RIESGO = {
  causaRaiz: "Dependencia de pruebas con proveedor externo.",
  fechaDetectado: "2026-12-20",
  entidadDetecta: "Persona",
  detectadoPor: tecnico1.nombre,
  origen: "Ejecución",
  codRiesgoBiblioteca: "BIB-002",
  plazo: "Medio",
  coste: "Medio",
  calidad: "Medio",
  vulnerabilidad: "Medio",
  mitigacion: "Reducir",
};
/** Writes open to a responsible Técnico: method, route, body, success status and refusal. */
const ESCRITURAS: [Metodo, string, object | undefined, number, string][] = [
  ["PATCH", "/api/gestiones/1/ediciones/2", FIRMAS, 200, SIN_AUTORIZACION_PROYECTO],
  [
    "PATCH",
    "/api/gestiones/1/ediciones/2/ultima-publicacion",
    { propuestaEsUltimaEdicion: true },
    200,
    SIN_AUTORIZACION_PROYECTO,
  ],
  ["POST", "/api/gestiones/1/riesgos", RIESGO, 201, ERROR_SIN_PERMISO_RIESGO],
  [
    "PUT",
    "/api/gestiones/1/riesgos/5",
    { ...RIESGO, causaRaiz: "Otra causa" },
    200,
    ERROR_SIN_PERMISO_RIESGO,
  ],
  ["DELETE", "/api/gestiones/1/riesgos/5", undefined, 200, ERROR_SIN_PERMISO_RIESGO],
];

const quitarResponsables = () =>
  sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables`.execute(bd.db);

const datos = async () =>
  (
    await sql`
      SELECT
        (SELECT jsonb_agg(p ORDER BY idproyecto) FROM gestion_riesgos_legacy.tbproyectos p) AS p,
        (SELECT jsonb_agg(e ORDER BY idedicion)
           FROM gestion_riesgos_legacy.tbproyectosediciones e) AS e,
        (SELECT jsonb_agg(r ORDER BY idriesgo) FROM gestion_riesgos_legacy.tbriesgos r) AS r
    `.execute(bd.db)
  ).rows;

describe.each([
  ["ajeno al proyecto", AJENO, false],
  ["que solo consta en la cadena de autorizados", SOLO_EN_CADENA, false],
  ["que solo consta en la cadena, sin responsables en el expediente", SOLO_EN_CADENA, true],
])("Técnico %s", (_caso, persona, sinResponsables) => {
  it("recibe 403 en cada escritura y los datos no cambian", async () => {
    if (sinResponsables) await quitarResponsables();
    const antes = await datos();
    const respuestas = [];
    for (const [metodo, url, payload] of ESCRITURAS) {
      const res = await pedir(persona, metodo, url, payload);
      respuestas.push([url, res.statusCode, res.json()]);
    }
    expect(respuestas).toEqual(ESCRITURAS.map(([, url, , , error]) => [url, 403, { error }]));
    expect(await datos()).toEqual(antes);
  });
});

it.each([
  ["en su propio nombre", RESPONSABLE],
  ["mediante «Actuar como»", suplantado("actuar")],
])("quien es responsable del expediente puede modificar %s", async (_caso, persona) => {
  const opciones = (await pedir(persona, "GET", OPCIONES)).json();
  expect(opciones.puedeEditar).toBe(true);
  expect(opciones.riesgosEliminablesIds).toContain(4);
  const antes = await datos();
  for (const [metodo, url, payload, estado] of ESCRITURAS) {
    expect([url, (await pedir(persona, metodo, url, payload)).statusCode]).toEqual([url, estado]);
  }
  expect(await datos()).not.toEqual(antes);
});

it("«Ver como» consulta las opciones, pero no modifica nada", async () => {
  const persona = suplantado("ver");
  const opciones = await pedir(persona, "GET", OPCIONES);
  expect(opciones.statusCode).toBe(200);
  expect(opciones.json()).toMatchObject({ puedeEditar: false, riesgosEliminablesIds: [] });
  const antes = await datos();
  for (const [metodo, url, payload] of ESCRITURAS) {
    expect((await pedir(persona, metodo, url, payload)).statusCode).toBe(403);
  }
  expect(await datos()).toEqual(antes);
});

it("las opciones de riesgo conservan quién las consulta y dicen quién puede modificar", async () => {
  for (const persona of [AJENO, SOLO_EN_CADENA]) {
    const res = await pedir(persona, "GET", OPCIONES);
    expect([res.statusCode, res.json()]).toEqual([403, { error: ERROR_SIN_PERMISO_RIESGO }]);
  }
  // The names in the chain only open the options when the expediente has no responsibles.
  await quitarResponsables();
  expect((await pedir(AJENO, "GET", OPCIONES)).statusCode).toBe(403);
  const res = await pedir(SOLO_EN_CADENA, "GET", OPCIONES);
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ puedeEditar: false, riesgosEliminablesIds: [] });
});

describe("consulta de las gestiones según quién la pide", () => {
  /** Responsible only by id: the name is not in `cadenanombreautorizados`. */
  const POR_ID = { ...RESPONSABLE, nombre: "Persona Prueba97" };
  const DE_CALIDAD = {
    sub: String(calidad1.id),
    nombre: calidad1.nombre,
    permisos: { ...NINGUN_PERMISO, EsUsuarioCalidad: true },
  };

  /** Project 2 is open to Calidad only, and it is the last one everybody opened. */
  beforeEach(async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbproyectos
        (idproyecto, proyecto, nombreusuariocalidad, cadenanombreautorizados)
      VALUES (2, 'EXP-PRUEBA-02', ${calidad2.nombre}, 'Persona Prueba96')`.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbcambios (idcambio, idproyecto, edicionfinal)
      VALUES (900, 1, 1), (901, 2, 1)`.execute(bd.db);
    await sql`
      INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, usuariored, nombre)
      VALUES (998, 'prueba98@empresa.test', 'prueba98', ${SOLO_EN_CADENA.nombre}),
             (999, 'prueba99@empresa.test', 'prueba99', ${AJENO.nombre})`.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbultimoproyecto (idproyecto, usuario, fecha)
      SELECT p.id, u.usuariored, p.fecha::timestamp
      FROM lanzadera_legacy.tbusuariosaplicaciones u,
           (VALUES (1, '2026-12-27'), (2, '2026-12-28')) AS p (id, fecha)`.execute(bd.db);
  });

  it.each(["arbol", "excel", "riesgos/3", "anexos", "cambios"])(
    "GET /api/gestiones/:id/%s",
    async (ruta) => {
      const leer = async (persona: Record<string, unknown>, id = 1) => {
        const res = await pedir(persona, "GET", `/api/gestiones/${id}/${ruta}`);
        const tipo = String(res.headers["content-type"]);
        return [res.statusCode, tipo.includes("json") ? res.json() : tipo];
      };
      const completo = await leer(DE_CALIDAD);
      expect(completo[0]).toBe(200);
      expect(await leer(POR_ID)).toEqual(completo);
      expect(await leer(SOLO_EN_CADENA)).toEqual(completo);
      const error = "No tiene permisos para consultar esta gestión de riesgo.";
      expect(await leer(AJENO)).toEqual([403, { error }]);
      expect(await leer(POR_ID, 2)).toEqual([403, { error }]);
    },
  );

  const PROYECTO_1 = {
    gestiones: [1],
    opciones: { responsables: [tecnico1.nombre, tecnico2.nombre], calidad: [calidad1.nombre] },
    cambios: [1],
    ultimo: 1,
    registrar: [403, 204],
  };
  const NADA = {
    gestiones: [],
    opciones: { responsables: [], calidad: [] },
    cambios: [],
    ultimo: null,
    registrar: [403, 403],
  };
  const TODO = {
    gestiones: [1, 2],
    opciones: { ...PROYECTO_1.opciones, calidad: [calidad1.nombre, calidad2.nombre] },
    cambios: [1, 2],
    ultimo: 2,
    registrar: [204, 204],
  };

  it.each([
    ["Técnico ajeno", AJENO, NADA],
    ["Técnico responsable", POR_ID, PROYECTO_1],
    ["Técnico que solo consta en la cadena", SOLO_EN_CADENA, PROYECTO_1],
    ["Calidad", DE_CALIDAD, TODO],
  ])("listas y último proyecto: %s", async (_caso, persona, esperado) => {
    const leer = async (url: string) => (await pedir(persona, "GET", url)).json();
    const ids = (filas: { idProyecto: number }[]) =>
      [...new Set(filas.map((f) => f.idProyecto))].sort();
    const visto = {
      gestiones: ids((await leer("/api/gestiones")).gestiones),
      opciones: await leer("/api/gestiones/opciones-filtro"),
      cambios: ids((await leer("/api/cambios")).elementos),
      ultimo: (await leer("/api/ultimo-proyecto")).idProyecto,
      registrar: [] as number[],
    };
    for (const idProyecto of [2, 1]) {
      const res = await pedir(persona, "PUT", "/api/ultimo-proyecto", { idProyecto });
      visto.registrar.push(res.statusCode);
    }
    expect(visto).toEqual(esperado);
  });
});
