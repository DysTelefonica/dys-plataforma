import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adaptadorAnexosFs } from "@dys/almacen-ficheros";
import type { FastifyInstance, HTTPMethods } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearLanzadera, permisos } from "../scripts/cert/pases.js";
import { ambitoDe, LIBRES, MENSAJE_SIN_ORDEN } from "../src/server/ambitos.js";
import { buildApp } from "../src/server/app.js";
import { TODAS_LAS_ORDENES } from "../src/server/ordenes.js";
import { sembrar } from "../src/server/seed-datos.js";
import { claveAnexo } from "../src/shared/anexos.js";
import {
  type Orden,
  ordenesSchema,
  PARTES_EXPEDIENTES,
  RUTA_ORDENES,
} from "../src/shared/ordenes.js";
import { SESSION_SECRET } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Expedientes con el pase de un token personal (`v: 2`, D110 Fase c):
 *  - Cobertura total de rutas `/api/*`: toda ruta está en `LIBRES`, `TODAS_LAS_ORDENES` o `EXCLUIDAS_DE_TOKEN`.
 *  - Cada orden declarada exige su ámbito (`cambiar` incluye `leer`) Y el perfil de la persona (intersección).
 *  - Toda ruta excluida (escrituras, UI/exportación) y desconocida devuelve 403 sin tocar la BD.
 *  - Paridad de `GET /api/ordenes` con el comportamiento real del servidor en múltiples matrices (perfil × ámbitos).
 *  - Rechazos de seguridad del pase v2 (suplantación, caducado, aud, firma, sin acceso, sin fuga del nombre/cabecera).
 */

const AHORA = new Date("2026-12-14T10:00:00Z");
const AHORA_S = Math.floor(AHORA.getTime() / 1000);
const lanzadera = crearLanzadera();

const TODOS_LEER = PARTES_EXPEDIENTES.map((p) => ambitoDe(p, "leer"));
const TODOS_CAMBIAR = PARTES_EXPEDIENTES.map((p) => ambitoDe(p, "cambiar"));

const SOLO_TRAMITACION = new Set([
  "ver-enlaces",
  "ver-familia-enlace",
  "ver-cola-enlaces",
  "listar-catalogo-entidad",
  "buscar-suministradores",
]);

/**
 * Toda ruta `/api/*` registrada en modo Lanzadera que NO está en `LIBRES` ni en `TODAS_LAS_ORDENES`:
 * escrituras (POST/PUT/PATCH/DELETE), exportaciones Excel y lecturas exclusivas de la interfaz web.
 * Si se añade una ruta nueva a Expedientes, esta prueba obliga a clasificarla explícitamente.
 */
const EXCLUIDAS_DE_TOKEN: readonly string[] = [
  // Avisos y preferencias de sesión web
  "GET /api/avisos",
  "POST /api/avisos/:id/leido",
  "GET /api/preferencias/mostrar-estado",
  "PUT /api/preferencias/mostrar-estado",
  // Portada de la Lanzadera
  "GET /api/resumen",
  // Exportaciones Excel
  "GET /api/expedientes/exportar.xlsx",
  "GET /api/busqueda/exportar",
  "GET /api/busqueda/informe-unificado",
  "GET /api/expedientes/tecnica/exportar.xlsx",
  // Lecturas auxiliares de formularios de edición / catálogo de funciones
  "GET /api/expedientes/alta/propuesta",
  "GET /api/expedientes/:id/edicion",
  "GET /api/expedientes/:id/entidades/opciones",
  "GET /api/cambiar-tipo/padres",
  "GET /api/catalogo",
  "GET /api/catalogo/resultados",
  "GET /api/catalogo/resultados.xlsx",
  "GET /api/usuarios-tecnicos/existente",
  // Escrituras de expedientes, entidades, anexos, E2E y catálogo
  "POST /api/expedientes",
  "PUT /api/expedientes/:id",
  "DELETE /api/expedientes/:id",
  "POST /api/expedientes/:id/cambiar-tipo",
  "POST /api/expedientes/:id/e2e",
  "POST /api/expedientes/:id/e2e/exportar",
  "POST /api/expedientes/:id/e2e/json",
  "POST /api/expedientes/:id/e2e/desvincular",
  "POST /api/expedientes/:id/hitos",
  "DELETE /api/expedientes/:id/hitos/:fecha",
  "POST /api/expedientes/:id/modificados",
  "PUT /api/expedientes/:id/modificados/:idm",
  "DELETE /api/expedientes/:id/modificados/:idm",
  "POST /api/expedientes/:id/anexos",
  "DELETE /api/expedientes/:id/anexos/:doc",
  "POST /api/expedientes/:id/comerciales",
  "DELETE /api/expedientes/:id/comerciales/:idRel",
  "POST /api/expedientes/:id/cpvs",
  "DELETE /api/expedientes/:id/cpvs/:idRel",
  "POST /api/expedientes/:id/lugares",
  "DELETE /api/expedientes/:id/lugares/:idRel",
  "POST /api/expedientes/:id/pecal",
  "DELETE /api/expedientes/:id/pecal/:idRel",
  "POST /api/expedientes/:id/racs",
  "DELETE /api/expedientes/:id/racs/:idRel",
  "POST /api/expedientes/:id/responsables",
  "PATCH /api/expedientes/:id/responsables/:idRel",
  "DELETE /api/expedientes/:id/responsables/:idRel",
  "POST /api/expedientes/:id/anualidades",
  "DELETE /api/expedientes/:id/anualidades/:anio",
  "POST /api/expedientes/:id/entidades/calidad",
  "PATCH /api/expedientes/:id/entidades/calidad/:registroId/principal",
  "DELETE /api/expedientes/:id/entidades/calidad/:registroId",
  "POST /api/expedientes/:id/entidades/seguridad",
  "PATCH /api/expedientes/:id/entidades/seguridad/:registroId/principal",
  "DELETE /api/expedientes/:id/entidades/seguridad/:registroId",
  "POST /api/expedientes/:id/suministradores",
  "PATCH /api/expedientes/:id/suministradores/:rel",
  "DELETE /api/expedientes/:id/suministradores/:rel",
  "PUT /api/catalogo/respuestas/:funcionId",
  "PUT /api/catalogo/terminado",
  "POST /api/entidades/:clave",
  "PUT /api/entidades/:clave/:id",
  "DELETE /api/entidades/:clave/:id",
  "POST /api/entidades/empresas",
  "PUT /api/entidades/empresas/:id",
  "DELETE /api/entidades/empresas/:id",
  "POST /api/usuarios-tecnicos",
];

type PerfilPrueba = "tramitacion" | "consulta";

const paseToken = (
  perfil: PerfilPrueba,
  ambitos: readonly string[],
  extra: Record<string, unknown> = {},
) =>
  lanzadera.pase({
    v: 2,
    iat: AHORA_S,
    exp: AHORA_S + 60,
    sub: perfil === "tramitacion" ? "601" : "602",
    correo:
      perfil === "tramitacion" ? "prueba-tram@ejemplo.invalid" : "prueba-cons@ejemplo.invalid",
    usuario_red: perfil === "tramitacion" ? "red601" : "red602",
    nombre: perfil === "tramitacion" ? "Persona Prueba01" : "Persona Prueba02",
    admin_general: false,
    permisos:
      perfil === "tramitacion" ? permisos("EsUsuarioAdministrador") : permisos("EsUsuarioTecnico"),
    token: { id: 42, nombre: "TokenPruebaLocal", ambitos: [...ambitos] },
    ...extra,
  });

let bd: BdTemporal;
let app: FastifyInstance;
let raizAnexos: string;

/** Cada método y ruta `/api/*` registrados en el servidor, tal como los imprime Fastify. */
function rutasDelServidor(instancia: FastifyInstance): string[] {
  const rutas: string[] = [];
  const trozos: string[] = [];
  for (const linea of instancia.printRoutes({ commonPrefix: false }).split("\n")) {
    const m = /^([│ ]*)[├└]── (\S+)(?: \(([A-Z, ]+)\))?$/.exec(linea);
    if (!m) continue;
    const nivel = (m[1] as string).length / 4;
    trozos[nivel] = m[2] as string;
    const ruta = trozos.slice(0, nivel + 1).join("");
    if (ruta !== "/api" && !ruta.startsWith("/api/")) continue;
    for (const metodo of (m[3] ?? "").split(",").map((s) => s.trim())) {
      if (metodo && metodo !== "HEAD" && metodo !== "OPTIONS") rutas.push(`${metodo} ${ruta}`);
    }
  }
  return rutas.sort();
}

/** Identificadores reales sembrados en la BD de pruebas para ejecutar cada orden con 200. */
let expId: number;
let suministradorId: number;
let docId: number;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);

  const exp = (
    await sql<{ id: number }>`
      SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
      ORDER BY idexpediente LIMIT 1`.execute(bd.db)
  ).rows[0];
  if (!exp) throw new Error("La semilla no creó ningún expediente.");
  expId = exp.id;

  const sum = (
    await sql<{ id: number }>`
      SELECT idsuministrador AS id FROM expedientes_legacy.tbsuministradores
      ORDER BY idsuministrador LIMIT 1`.execute(bd.db)
  ).rows[0];
  if (!sum) throw new Error("La semilla no creó ningún suministrador.");
  suministradorId = sum.id;

  // Fixture de anexo (fila en BD + fichero en almacenamiento temporal).
  raizAnexos = await mkdtemp(join(tmpdir(), "expedientes-token-anexos-"));
  const nombreAnexo = "prueba-token.txt";
  const filaDoc = (
    await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbexpedientesanexos (idexpediente, nombredocumento)
      VALUES (${expId}, ${nombreAnexo})
      RETURNING iddocumento AS id`.execute(bd.db)
  ).rows[0];
  if (!filaDoc) throw new Error("No se pudo crear el anexo de prueba.");
  docId = filaDoc.id;

  const clave = claveAnexo(expId, nombreAnexo);
  const destino = join(raizAnexos, clave);
  await mkdir(join(raizAnexos, clave.split("/").slice(0, -1).join("/")), { recursive: true });
  await writeFile(destino, "contenido de prueba del anexo", "utf8");

  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => AHORA,
    lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: true },
    almacenAnexos: { almacen: adaptadorAnexosFs(raizAnexos), maxBytes: 1024 * 1024 },
  });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
  if (raizAnexos) await rm(raizAnexos, { recursive: true, force: true });
});

function urlDeOrden(orden: Orden): string {
  const ruta = orden.ruta
    .replace(":id", String(expId))
    .replace(":doc", String(docId))
    .replace(":clave", "organos")
    .replace(":tipo", "2")
    .replace(`/api/suministradores/${expId}`, `/api/suministradores/${suministradorId}`);
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(orden.ejemplo.consulta)) {
    params.set(k, k === "id" ? String(expId) : v);
  }
  const qs = params.toString();
  return qs ? `${ruta}?${qs}` : ruta;
}

const sinLaParte = (parte: string) =>
  TODOS_CAMBIAR.filter((a) => !a.startsWith(`expedientes.${parte}:`));

async function conteoTablas(): Promise<Record<string, number>> {
  const { rows } = await sql<{
    expedientes: string;
    anexos: string;
    suministradores: string;
    hitos: string;
    modificados: string;
    enlaces: string;
  }>`
    SELECT
      (SELECT count(*) FROM expedientes_legacy.tbexpedientes) AS expedientes,
      (SELECT count(*) FROM expedientes_legacy.tbexpedientesanexos) AS anexos,
      (SELECT count(*) FROM expedientes_legacy.tbsuministradores) AS suministradores,
      (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos) AS hitos,
      (SELECT count(*) FROM expedientes_legacy.tbexpedientesmodificados) AS modificados,
      (SELECT count(*) FROM expedientes_legacy.tbe2eenlaces) AS enlaces`.execute(bd.db);
  const r = rows[0];
  if (!r) throw new Error("No se pudo leer el recuento de tablas.");
  return {
    expedientes: Number(r.expedientes),
    anexos: Number(r.anexos),
    suministradores: Number(r.suministradores),
    hitos: Number(r.hitos),
    modificados: Number(r.modificados),
    enlaces: Number(r.enlaces),
  };
}

describe("cobertura exhaustiva de rutas /api/* en modo Lanzadera", () => {
  it("toda ruta registrada está exactamente en LIBRES, TODAS_LAS_ORDENES o EXCLUIDAS_DE_TOKEN", () => {
    // Recogemos las rutas de un arranque limpio con onRoute antes de registrar las rutas.
    const declaradas = new Set(TODAS_LAS_ORDENES.map((o) => `${o.metodo} ${o.ruta}`));
    const excluidas = new Set(EXCLUIDAS_DE_TOKEN);

    // Ningún solapamiento entre los tres conjuntos.
    for (const r of LIBRES) {
      expect(declaradas.has(r), `solapamiento LIBRES/ORDENES: ${r}`).toBe(false);
      expect(excluidas.has(r), `solapamiento LIBRES/EXCLUIDAS: ${r}`).toBe(false);
    }
    for (const r of declaradas) {
      expect(excluidas.has(r), `solapamiento ORDENES/EXCLUIDAS: ${r}`).toBe(false);
    }
  });

  it("ninguna ruta real de buildApp queda sin clasificar", () => {
    const reales = rutasDelServidor(app);
    const conocidas = [
      ...LIBRES,
      ...TODAS_LAS_ORDENES.map((o) => `${o.metodo} ${o.ruta}`),
      ...EXCLUIDAS_DE_TOKEN,
    ].sort();
    expect(reales).toEqual(conocidas);
  });
});

describe("cada orden declarada: ámbito leer, ámbito cambiar, sin ámbito e intersección con perfil", () => {
  it.each(TODAS_LAS_ORDENES.map((o) => [o.nombre, o] as const))("%s", async (_nombre, orden) => {
    const url = urlDeOrden(orden);
    const leer = ambitoDe(orden.parte, "leer");
    const cambiar = ambitoDe(orden.parte, "cambiar");

    // 1. Token con :leer + Tramitación -> 200
    const resLeer = await app.inject({
      method: "GET",
      url,
      headers: paseToken("tramitacion", [leer]),
    });
    expect(resLeer.statusCode, `leer ${url}: ${resLeer.body}`).toBe(200);

    // 2. Token con :cambiar + Tramitación -> 200 (cambiar implica leer)
    const resCambiar = await app.inject({
      method: "GET",
      url,
      headers: paseToken("tramitacion", [cambiar]),
    });
    expect(resCambiar.statusCode, `cambiar ${url}: ${resCambiar.body}`).toBe(200);

    // 3. Token SIN el ámbito de esa parte -> 403 con codigo token_sin_ambito y ambito exacto
    const resSinAmbito = await app.inject({
      method: "GET",
      url,
      headers: paseToken("tramitacion", sinLaParte(orden.parte)),
    });
    expect(resSinAmbito.statusCode, `sin ámbito ${url}`).toBe(403);
    expect(resSinAmbito.json()).toEqual({
      error: `El token no tiene el ámbito ${leer}, que esta operación necesita.`,
      codigo: "token_sin_ambito",
      ambito: leer,
    });

    // 4. Consulta CON el ámbito -> 403 SIN codigo token_sin_ambito en las órdenes de solo Tramitación; 200 en el resto
    const resConsulta = await app.inject({
      method: "GET",
      url,
      headers: paseToken("consulta", [leer]),
    });
    if (SOLO_TRAMITACION.has(orden.nombre)) {
      expect(resConsulta.statusCode, `consulta restringida ${url}`).toBe(403);
      const cuerpo = resConsulta.json() as { codigo?: string };
      expect(cuerpo.codigo).not.toBe("token_sin_ambito");
    } else {
      expect(resConsulta.statusCode, `consulta permitida ${url}: ${resConsulta.body}`).toBe(200);
    }
  });
});

describe("rutas excluidas (escrituras, UI/exportación) y rutas inexistentes", () => {
  const concretar = (ruta: string) =>
    ruta
      .replace(":id", String(expId))
      .replace(":doc", String(docId))
      .replace(":clave", "organos")
      .replace(":tipo", "2")
      .replace(":fecha", "2026-12-14T10:00:00")
      .replace(":idm", "1")
      .replace(":idRel", "1")
      .replace(":anio", "2026")
      .replace(":registroId", "1")
      .replace(":rel", "1")
      .replace(":funcionId", "EXP-001");

  it("rechaza con 403 todas las rutas excluidas y /api/no-existe incluso con todos los ámbitos :cambiar, sin alterar la BD", async () => {
    const antes = await conteoTablas();
    const headers = paseToken("tramitacion", TODOS_CAMBIAR);

    for (const entrada of [...EXCLUIDAS_DE_TOKEN, "GET /api/no-existe", "POST /api/no-existe"]) {
      const [metodo, plantilla] = entrada.split(" ") as [HTTPMethods, string];
      const res = await app.inject({
        method: metodo,
        url: concretar(plantilla),
        headers,
        ...(metodo !== "GET" && metodo !== "DELETE" ? { payload: {} } : {}),
      });
      expect(res.statusCode, entrada).toBe(403);
      expect(res.json(), entrada).toEqual({ error: MENSAJE_SIN_ORDEN });
    }

    expect(await conteoTablas()).toEqual(antes);
  });
});

describe("paridad de GET /api/ordenes frente al servidor real", () => {
  const MATRICES: [string, PerfilPrueba, readonly string[]][] = [
    ["tramitación con todo en leer", "tramitacion", TODOS_LEER],
    ["tramitación con todo en cambiar", "tramitacion", TODOS_CAMBIAR],
    [
      "tramitación solo tareas y documentos",
      "tramitacion",
      [ambitoDe("tareas", "leer"), ambitoDe("documentos", "cambiar")],
    ],
    ["consulta con todo en cambiar", "consulta", TODOS_CAMBIAR],
    ["consulta solo suministradores", "consulta", [ambitoDe("suministradores", "leer")]],
  ];

  it.each(MATRICES)(
    "%s: cada orden ofrecida responde 200 y cada orden omitida responde 403",
    async (_caso, perfil, ambitos) => {
      const headers = paseToken(perfil, ambitos);
      const resOrdenes = await app.inject({ method: "GET", url: RUTA_ORDENES, headers });
      expect(resOrdenes.statusCode, resOrdenes.body).toBe(200);
      const { ordenes } = ordenesSchema.parse(resOrdenes.json());
      const ofrecidas = new Set(ordenes.map((o) => o.nombre));

      // `siguientes` solo referencia órdenes presentes en la respuesta.
      for (const o of ordenes) {
        for (const sig of o.siguientes) {
          expect(ofrecidas.has(sig), `${o.nombre} -> ${sig}`).toBe(true);
        }
      }

      for (const orden of TODAS_LAS_ORDENES) {
        const res = await app.inject({ method: "GET", url: urlDeOrden(orden), headers });
        if (ofrecidas.has(orden.nombre)) {
          expect(res.statusCode, `ofrecida ${orden.nombre}: ${res.body}`).toBe(200);
        } else {
          expect(res.statusCode, `omitida ${orden.nombre}`).toBe(403);
        }
      }
    },
  );
});

describe("rechazos de seguridad del pase v2 y no fuga de metadatos del token", () => {
  it("rechaza con 401 un pase v2 con claim de suplantación", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/tareas",
      headers: paseToken("tramitacion", TODOS_LEER, {
        suplantacion: { actor_id_lanzadera: "99", actor_nombre: "Admin Prueba", modo: "ver" },
      }),
    });
    expect(res.statusCode).toBe(401);
  });

  it("rechaza con 401 un pase v2 caducado, con aud incorrecta o con firma inválida", async () => {
    const otraLanzadera = crearLanzadera("otra-clave");
    const casos = [
      paseToken("tramitacion", TODOS_LEER, { iat: 1_000_000, exp: 1_000_060 }),
      paseToken("tramitacion", TODOS_LEER, { aud: "otra-app" }),
      otraLanzadera.pase({
        v: 2,
        iat: AHORA_S,
        exp: AHORA_S + 60,
        token: { id: 42, nombre: "TokenAjeno", ambitos: [...TODOS_LEER] },
      }),
    ];
    for (const headers of casos) {
      const res = await app.inject({ method: "GET", url: "/api/tareas", headers });
      expect(res.statusCode).toBe(401);
    }
  });

  it("rechaza con 403 a una persona sin permiso de Expedientes aunque lleve un pase v2 con ámbitos", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/tareas",
      headers: lanzadera.pase({
        v: 2,
        iat: AHORA_S,
        exp: AHORA_S + 60,
        sub: "603",
        correo: "prueba-sinacceso@ejemplo.invalid",
        nombre: "Persona Prueba03",
        admin_general: false,
        permisos: permisos("EsUsuarioSinAcceso"),
        token: { id: 43, nombre: "TokenSinAcceso", ambitos: [...TODOS_LEER] },
      }),
    });
    expect(res.statusCode).toBe(403);
  });

  it("las respuestas de error nunca filtran el nombre del token ni la cabecera x-lanzadera-pase", async () => {
    const headers = paseToken("tramitacion", [ambitoDe("documentos", "leer")]);
    const tokenHeader = headers["x-lanzadera-pase"];
    for (const [method, url] of [
      ["GET", "/api/tareas"],
      ["POST", "/api/expedientes"],
      ["GET", "/api/no-existe"],
    ] as const) {
      const res = await app.inject({ method, url, headers });
      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain("TokenPruebaLocal");
      expect(res.body).not.toContain(tokenHeader);
      expect(res.body).not.toContain("x-lanzadera-pase");
    }
  });
});
