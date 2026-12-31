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

/* A Técnico reads every project and writes only where responsible of the expediente. */

const { tecnico1, calidad1, calidad2 } = REPARTO_PROPIO;
const RESPONSABLE = { sub: String(tecnico1.id), nombre: tecnico1.nombre };
const AJENO = { sub: "999", nombre: "Persona Prueba99" };
/** Named in `cadenanombreautorizados`, but not among the responsibles of the expediente. */
const SOLO_EN_CADENA = { sub: "998", nombre: "Persona Prueba98" };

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

type Metodo = "GET" | "PUT" | "PATCH" | "POST" | "DELETE";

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

const LECTURAS = [
  "/api/gestiones",
  "/api/gestiones/excel",
  "/api/gestiones/opciones-filtro",
  "/api/gestiones/1/arbol",
  "/api/gestiones/1/excel",
  "/api/gestiones/1/riesgos/3",
  "/api/gestiones/1/riesgos/opciones",
  "/api/gestiones/1/anexos",
  "/api/gestiones/1/cambios",
  "/api/gestiones/1/proyecto",
  "/api/cambios",
  "/api/ultimo-proyecto",
];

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
const ESCRITURAS: [Metodo, string, object, number, string][] = [
  ["PATCH", "/api/gestiones/1/ediciones/2", FIRMAS, 200, SIN_AUTORIZACION_PROYECTO],
  [
    "PATCH",
    "/api/gestiones/1/ediciones/2/ultima-publicacion",
    { propuestaEsUltimaEdicion: true },
    200,
    SIN_AUTORIZACION_PROYECTO,
  ],
  ["POST", "/api/gestiones/1/riesgos", RIESGO, 201, ERROR_SIN_PERMISO_RIESGO],
];
/** Reserved to Calidad and Administrador, whoever the Técnico is. */
const SOLO_CALIDAD: [Metodo, string][] = [
  ["GET", "/api/biblioteca"],
  ["GET", "/api/expedientes/buscar"],
  ["GET", "/api/expedientes/1/datos"],
  ["POST", "/api/gestiones"],
  ["PATCH", "/api/gestiones/1"],
  ["DELETE", "/api/gestiones/1"],
  ["POST", "/api/gestiones/1/riesgos-oferta"],
  ["PATCH", "/api/gestiones/1/riesgos-oferta/1"],
  ["DELETE", "/api/gestiones/1/riesgos-oferta/1"],
  ["POST", "/api/gestiones/1/ediciones/1/reabrir"],
  ["DELETE", "/api/gestiones/1/ediciones/2"],
];

const datos = async () =>
  (
    await sql`
      SELECT
        (SELECT jsonb_agg(p ORDER BY idproyecto) FROM gestion_riesgos_legacy.tbproyectos p) AS p,
        (SELECT jsonb_agg(e ORDER BY idedicion)
           FROM gestion_riesgos_legacy.tbproyectosediciones e) AS e,
        (SELECT jsonb_agg(r ORDER BY idriesgo) FROM gestion_riesgos_legacy.tbriesgos r) AS r,
        (SELECT jsonb_agg(o ORDER BY idriesgoext)
           FROM gestion_riesgos_legacy.tbriesgosaintegrar o) AS o
    `.execute(bd.db)
  ).rows;

describe.each([
  ["ajeno al proyecto", AJENO],
  ["que solo consta en la cadena de autorizados", SOLO_EN_CADENA],
])("Técnico %s", (_caso, persona) => {
  it("lee todas las rutas y el servidor le dice que no puede modificar", async () => {
    expect(
      (await pedir(persona, "PUT", "/api/ultimo-proyecto", { idProyecto: 1 })).statusCode,
    ).toBe(204);
    const estados: Record<string, number> = {};
    for (const url of LECTURAS) estados[url] = (await pedir(persona, "GET", url)).statusCode;
    expect(estados).toEqual(Object.fromEntries(LECTURAS.map((url) => [url, 200])));

    const cuerpo = async (url: string) => (await pedir(persona, "GET", url)).json();
    expect((await cuerpo("/api/gestiones")).total).toBe(1);
    expect((await cuerpo("/api/gestiones/1/arbol")).puedeModificar).toBe(false);
    expect((await cuerpo("/api/gestiones/1/proyecto")).puedeModificar).toBe(false);
    expect(await cuerpo("/api/gestiones/1/riesgos/opciones")).toMatchObject({
      puedeEditar: false,
      riesgosEliminablesIds: [],
    });
  });

  it("recibe 403 en cada escritura y los datos no cambian", async () => {
    const antes = await datos();
    for (const [metodo, url, payload, , error] of ESCRITURAS) {
      const res = await pedir(persona, metodo, url, payload);
      expect([url, res.statusCode, res.json()]).toEqual([url, 403, { error }]);
    }
    expect(await datos()).toEqual(antes);
  });
});

it("quien es responsable del expediente puede modificar, también si se actúa en su nombre", async () => {
  const suplantacion = { actor_id_lanzadera: "9", actor_nombre: "Persona Prueba09" };
  for (const persona of [
    RESPONSABLE,
    { ...RESPONSABLE, suplantacion: { ...suplantacion, modo: "actuar" } },
  ]) {
    const arbol = await pedir(persona, "GET", "/api/gestiones/1/arbol");
    expect(arbol.json().puedeModificar).toBe(true);
    const opciones = await pedir(persona, "GET", "/api/gestiones/1/riesgos/opciones");
    expect(opciones.json().puedeEditar).toBe(true);
    // Main project data stay with Calidad and Administrador.
    const proyecto = await pedir(persona, "GET", "/api/gestiones/1/proyecto");
    expect(proyecto.json().puedeModificar).toBe(false);
  }
  const actuando = { ...RESPONSABLE, suplantacion: { ...suplantacion, modo: "actuar" } };
  for (const [metodo, url, payload, estado] of ESCRITURAS) {
    expect([url, (await pedir(actuando, metodo, url, payload)).statusCode]).toEqual([url, estado]);
  }

  const viendo = { ...RESPONSABLE, suplantacion: { ...suplantacion, modo: "ver" } };
  const arbol = await pedir(viendo, "GET", "/api/gestiones/1/arbol");
  expect([arbol.statusCode, arbol.json().puedeModificar]).toEqual([200, false]);
  const antes = await datos();
  for (const [metodo, url, payload] of ESCRITURAS) {
    expect((await pedir(viendo, metodo, url, payload)).statusCode).toBe(403);
  }
  expect(await datos()).toEqual(antes);
});

it("lo reservado a Calidad sigue cerrado para todo Técnico", async () => {
  const antes = await datos();
  for (const [metodo, url] of SOLO_CALIDAD) {
    const res = await pedir(RESPONSABLE, metodo, url, metodo === "GET" ? undefined : {});
    expect([metodo, url, res.statusCode]).toEqual([metodo, url, 403]);
  }
  expect(await datos()).toEqual(antes);
});
