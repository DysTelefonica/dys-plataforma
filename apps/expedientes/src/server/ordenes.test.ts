import { createLogger, registerObservability, type StructuredLogEvent } from "@dys/registro";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import {
  ordenesSchema,
  PARTES_EXPEDIENTES,
  RUTA_ORDENES,
  VERSION_ORDENES,
} from "../shared/ordenes.js";
import {
  APLICACION_DE_AMBITOS,
  ambitoDe,
  LIBRES,
  MENSAJE_SIN_ORDEN,
  puedeConToken,
  registrarAmbitos,
  tieneAmbito,
} from "./ambitos.js";
import type { Identidad, TokenIdentidad } from "./identidad/puerto.js";
import { ordenesDe, registrarOrdenes, TODAS_LAS_ORDENES } from "./ordenes.js";

const identidadBase = (cambios: Partial<Identidad> = {}): Identidad => ({
  usuarioId: "1",
  nombre: "Persona Prueba01",
  perfil: "Tramitación",
  esAdmin: false,
  idLanzadera: 501,
  usuarioRed: "red501",
  ...cambios,
});

const token = (ambitos: readonly string[]): TokenIdentidad => ({
  id: 7,
  nombre: "Equipo de pruebas",
  ambitos,
});

describe("catálogo de órdenes de solo lectura (TODAS_LAS_ORDENES)", () => {
  it("pasa ordenesSchema.parse con la versión del contrato", () => {
    const validado = ordenesSchema.parse({
      version: VERSION_ORDENES,
      ordenes: TODAS_LAS_ORDENES,
    });
    expect(validado.ordenes).toHaveLength(TODAS_LAS_ORDENES.length);
    expect(validado.ordenes.length).toBe(21);
  });

  it("todas las órdenes son estrictamente de solo lectura (GET, leer, confirmacionFuerte=false)", () => {
    for (const orden of TODAS_LAS_ORDENES) {
      expect(orden.metodo, orden.nombre).toBe("GET");
      expect(orden.nivel, orden.nombre).toBe("leer");
      expect(orden.confirmacionFuerte, orden.nombre).toBe(false);
    }
  });

  it("todas las partes pertenecen al catálogo oficial de Lanzadera y las 4 tienen órdenes", () => {
    const oficiales = new Set<string>(PARTES_EXPEDIENTES);
    expect([...oficiales]).toEqual(["expedientes", "suministradores", "documentos", "tareas"]);
    const usadas = new Set<string>();
    for (const orden of TODAS_LAS_ORDENES) {
      expect(oficiales.has(orden.parte), `${orden.nombre}: ${orden.parte}`).toBe(true);
      usadas.add(orden.parte);
    }
    expect([...usadas].sort()).toEqual([...PARTES_EXPEDIENTES].sort());
  });

  it("los nombres y las rutas son únicos y todas las referencias en siguientes existen", () => {
    const nombres = TODAS_LAS_ORDENES.map((o) => o.nombre);
    expect(new Set(nombres).size).toBe(nombres.length);

    const rutas = TODAS_LAS_ORDENES.map((o) => `${o.metodo} ${o.ruta}`);
    expect(new Set(rutas).size).toBe(rutas.length);

    const conjunto = new Set(nombres);
    for (const orden of TODAS_LAS_ORDENES) {
      for (const siguiente of orden.siguientes) {
        expect(conjunto.has(siguiente), `${orden.nombre} -> ${siguiente}`).toBe(true);
      }
    }
  });
});

describe("comprobación de ámbitos (tieneAmbito y puedeConToken)", () => {
  it("el nivel cambiar implica leer, pero leer no implica cambiar", () => {
    expect(APLICACION_DE_AMBITOS).toBe("expedientes");
    expect(ambitoDe("expedientes", "leer")).toBe("expedientes.expedientes:leer");
    expect(ambitoDe("documentos", "cambiar")).toBe("expedientes.documentos:cambiar");

    const soloLeer = token(["expedientes.expedientes:leer"]);
    expect(tieneAmbito(soloLeer, "expedientes", "leer")).toBe(true);
    expect(tieneAmbito(soloLeer, "expedientes", "cambiar")).toBe(false);
    expect(tieneAmbito(soloLeer, "tareas", "leer")).toBe(false);

    const conCambiar = token(["expedientes.documentos:cambiar"]);
    expect(tieneAmbito(conCambiar, "documentos", "leer")).toBe(true);
    expect(tieneAmbito(conCambiar, "documentos", "cambiar")).toBe(true);
    expect(tieneAmbito(conCambiar, "suministradores", "leer")).toBe(false);

    expect(puedeConToken(conCambiar, { parte: "documentos", nivel: "leer" })).toBe(true);
    expect(puedeConToken(soloLeer, { parte: "documentos", nivel: "leer" })).toBe(false);
  });
});

describe("ordenesDe: intersección de perfil y ámbitos y poda de siguientes", () => {
  const SOLO_TRAMITACION = [
    "ver-enlaces",
    "ver-familia-enlace",
    "ver-cola-enlaces",
    "listar-catalogo-entidad",
    "buscar-suministradores",
  ];

  it("sin token, Tramitación ve todas las órdenes y Consulta omite las de Tramitación", () => {
    const tram = ordenesDe(identidadBase({ perfil: "Tramitación" }));
    expect(tram.ordenes.map((o) => o.nombre)).toEqual(TODAS_LAS_ORDENES.map((o) => o.nombre));

    const cons = ordenesDe(identidadBase({ perfil: "Consulta" }));
    const nombresCons = cons.ordenes.map((o) => o.nombre);
    for (const restringida of SOLO_TRAMITACION) {
      expect(nombresCons).not.toContain(restringida);
    }
    for (const o of cons.ordenes) {
      for (const s of o.siguientes) {
        expect(nombresCons, `${o.nombre} -> ${s}`).toContain(s);
      }
    }
  });

  it("con token, aplica la intersección con el perfil y filtra siguientes a las ofrecidas", () => {
    const todosLosAmbitos = PARTES_EXPEDIENTES.map((p) => ambitoDe(p, "leer"));
    const consConTodo = ordenesDe(
      identidadBase({ perfil: "Consulta", token: token(todosLosAmbitos) }),
    );
    const nombresCons = consConTodo.ordenes.map((o) => o.nombre);
    for (const restringida of SOLO_TRAMITACION) {
      expect(nombresCons).not.toContain(restringida);
    }

    const soloTareas = ordenesDe(
      identidadBase({ perfil: "Tramitación", token: token(["expedientes.tareas:cambiar"]) }),
    );
    const nombresTareas = soloTareas.ordenes.map((o) => o.nombre);
    expect(nombresTareas).toEqual(["ver-tareas", "ver-proximos", "ver-informe-tarea"]);
    for (const o of soloTareas.ordenes) {
      for (const s of o.siguientes) {
        expect(nombresTareas).toContain(s);
      }
    }
  });
});

describe("registrarAmbitos: hook de aplicación de ámbitos y auditoría", () => {
  async function crearAppPrueba(identidad: Identidad | null) {
    const eventos: StructuredLogEvent[] = [];
    const logger = createLogger({
      serviceName: "expedientes-test",
      environment: "test",
      stdout: {
        write: (line) => {
          eventos.push(JSON.parse(line) as StructuredLogEvent);
        },
      },
      stderr: {
        write: (line) => {
          eventos.push(JSON.parse(line) as StructuredLogEvent);
        },
      },
    });
    const app = Fastify();
    registerObservability(app, logger);
    app.decorateRequest("identidad", null);
    app.addHook("onRequest", async (request) => {
      request.identidad = identidad;
    });
    registrarAmbitos(app, TODAS_LAS_ORDENES);
    registrarOrdenes(app);
    app.get("/api/healthz", async () => ({ status: "ok" }));
    app.get("/api/me", async () => ({ ok: true }));
    app.get("/api/tareas", async () => ({ tareas: [] }));
    app.get("/api/avisos", async () => ({ avisos: [] }));
    app.post("/api/expedientes", async () => ({ id: 1 }));
    await app.ready();
    return { app, eventos };
  }

  it("permite las rutas LIBRES con cualquier token, aunque no tenga ámbitos de esa parte", async () => {
    const { app } = await crearAppPrueba(
      identidadBase({ token: token(["expedientes.documentos:leer"]) }),
    );
    try {
      for (const ruta of [RUTA_ORDENES, "/api/me", "/api/healthz"]) {
        expect(LIBRES.has(`GET ${ruta}`)).toBe(true);
        const res = await app.inject({ method: "GET", url: ruta });
        expect(res.statusCode, ruta).toBe(200);
      }
    } finally {
      await app.close();
    }
  });

  it("permite GET y HEAD cuando el token tiene el ámbito (leer o cambiar)", async () => {
    const { app } = await crearAppPrueba(
      identidadBase({ token: token(["expedientes.tareas:cambiar"]) }),
    );
    try {
      expect((await app.inject({ method: "GET", url: "/api/tareas" })).statusCode).toBe(200);
      expect((await app.inject({ method: "HEAD", url: "/api/tareas" })).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("rechaza con 403 token_sin_ambito y audita cuando falta el ámbito", async () => {
    const { app, eventos } = await crearAppPrueba(
      identidadBase({ token: token(["expedientes.documentos:leer"]) }),
    );
    try {
      const res = await app.inject({ method: "GET", url: "/api/tareas" });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({
        error: "El token no tiene el ámbito expedientes.tareas:leer, que esta operación necesita.",
        codigo: "token_sin_ambito",
        ambito: "expedientes.tareas:leer",
      });
      const auditoria = eventos.find((e) => e.event.action === "token.scope_denied");
      expect(auditoria?.resource).toEqual({ type: "personal_token", id: "7" });
      expect(auditoria?.details).toEqual({
        id: 7,
        route: "GET /api/tareas",
        code: "token_sin_ambito",
        scope: "expedientes.tareas:leer",
      });
    } finally {
      await app.close();
    }
  });

  it("rechaza con 403 sin orden y audita en rutas excluidas, escrituras y desconocidas", async () => {
    const todos = PARTES_EXPEDIENTES.map((p) => ambitoDe(p, "cambiar"));
    const { app, eventos } = await crearAppPrueba(identidadBase({ token: token(todos) }));
    try {
      for (const [method, url] of [
        ["GET", "/api/avisos"],
        ["POST", "/api/expedientes"],
        ["GET", "/api/no-existe"],
      ] as const) {
        const res = await app.inject({ method, url });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
        expect(res.json()).toEqual({ error: MENSAJE_SIN_ORDEN });
      }
      const denegaciones = eventos.filter((e) => e.event.action === "token.scope_denied");
      expect(denegaciones.length).toBeGreaterThanOrEqual(3);
      expect(denegaciones[0]?.resource).toEqual({ type: "personal_token", id: "7" });
      expect(denegaciones[0]?.details).toEqual({
        id: 7,
        route: "GET /api/avisos",
        code: "operacion_no_permitida",
      });
    } finally {
      await app.close();
    }
  });

  it("no interfiere cuando la petición no trae token", async () => {
    const { app } = await crearAppPrueba(identidadBase());
    try {
      expect((await app.inject({ method: "GET", url: "/api/avisos" })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url: "/api/expedientes" })).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
