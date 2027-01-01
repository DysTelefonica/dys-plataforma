import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const { tecnico1, calidad1, calidad2 } = REPARTO_PROPIO;

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  // Offer risks can only be written while edition 1 is the active one.
  await sql`DELETE FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 1`.execute(
    bd.db,
  );
  await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET edicion = 1 WHERE idedicion = 2`.execute(
    bd.db,
  );
  claves = await crearClaves();
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: restringida.db,
  });
});

afterEach(async () => {
  await app.close();
  await restringida.retirarRol();
  await bd.cerrar();
});

const suplantando = async (modo: "ver" | "actuar", confirmado: boolean) => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    {
      sub: String(calidad1.id),
      nombre: calidad1.nombre,
      suplantacion: { actor_id_lanzadera: "99", actor_nombre: "Persona Prueba09", modo },
    },
  ),
  "sec-fetch-site": "same-origin",
  ...(confirmado && { "x-confirmar-actuar": "1" }),
});

const datosGuardados = async () =>
  (
    await sql<{ fila: string }>`
      SELECT t::text AS fila FROM gestion_riesgos_legacy.tbproyectos t
      UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbproyectosediciones t
      UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbriesgos t
      UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbriesgosaintegrar t
      ORDER BY 1
    `.execute(bd.db)
  ).rows;

const FIRMAS = {
  elaborado: tecnico1.nombre,
  revisado: calidad1.nombre,
  aprobado: calidad2.nombre,
};
const RIESGO = {
  descripcion: "Riesgo sintético de prueba",
  causaRaiz: "Causa de prueba",
  fechaDetectado: "2026-12-20",
};

const FICHA_RIESGO = {
  ...RIESGO,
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

it.each([
  [
    "la edición de un proyecto",
    "PATCH",
    "/api/gestiones/1",
    200,
    {
      ...FIRMAS,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      juridica: "Jurídica Prueba A",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      nombreUsuarioCalidad: calidad1.nombre,
    },
  ],
  [
    "los datos de una edición",
    "PATCH",
    "/api/gestiones/1/ediciones/2",
    200,
    { ...FIRMAS, comentarios: "Comentario de prueba" },
  ],
  [
    "un riesgo de oferta",
    "POST",
    "/api/gestiones/1/riesgos-oferta",
    201,
    { ...RIESGO, trasladar: "Sí", codRiesgoBiblioteca: "BIB-001" },
  ],
  ["el alta de un riesgo", "POST", "/api/gestiones/1/riesgos", 201, FICHA_RIESGO],
  ["la edición de un riesgo", "PUT", "/api/gestiones/1/riesgos/5", 200, FICHA_RIESGO],
  ["el borrado de un riesgo", "DELETE", "/api/gestiones/1/riesgos/5", 200, undefined],
] as const)(
  "%s: actuando y confirmada se guarda y se audita; sin confirmar o viendo, no cambia nada",
  async (_caso, method, url, estado, payload) => {
    const pedir = async (modo: "ver" | "actuar", confirmado: boolean) =>
      app.inject({ method, url, payload, headers: await suplantando(modo, confirmado) });
    const antes = await datosGuardados();

    expect((await pedir("actuar", false)).statusCode).toBe(428);
    expect((await pedir("ver", true)).statusCode).toBe(403);
    expect(await datosGuardados()).toEqual(antes);

    const res = await pedir("actuar", true);
    expect([res.statusCode, res.json().error]).toEqual([estado, undefined]);
    expect(await datosGuardados()).not.toEqual(antes);

    const { rows } = await sql`
      SELECT actor_id, sujeto_id, modo, metodo, ruta FROM gestionriesgos.auditoria ORDER BY id
    `.execute(bd.db);
    const fila = { actor_id: 99, sujeto_id: calidad1.id, metodo: method, ruta: url };
    expect(rows).toEqual(["actuar", "ver", "actuar"].map((modo) => ({ ...fila, modo })));
  },
);

it("las opciones del alta de riesgos permiten editar actuando, pero no viendo", async () => {
  for (const [modo, puedeEditar] of [
    ["actuar", true],
    ["ver", false],
  ] as const) {
    const res = await app.inject({
      url: "/api/gestiones/1/riesgos/opciones",
      headers: await suplantando(modo, false),
    });
    const { riesgosEliminablesIds, ...opciones } = res.json();
    expect([res.statusCode, opciones.puedeEditar]).toEqual([200, puedeEditar]);
    expect(riesgosEliminablesIds.length > 0).toBe(puedeEditar);
  }
});
