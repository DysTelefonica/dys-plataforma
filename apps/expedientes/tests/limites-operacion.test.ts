import { generateKeyPairSync, sign } from "node:crypto";
import { NINGUN_PERMISO } from "@dys/identidad";
import {
  type DatabaseConnection,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Database } from "../src/server/db.js";
import {
  crearLimitadorOperaciones,
  grupoDeOperacion,
  LIMITES_OPERACION_DEFECTO,
  MENSAJE_LIMITE_OPERACION,
  VENTANA_OPERACION_MS,
} from "../src/server/limites-operacion.js";

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("Limitador de operaciones por actor", () => {
  it("aplica el tope por actor y grupo, calcula Retry-After y reinicia al vencer la ventana", () => {
    const limitador = crearLimitadorOperaciones({
      cuotas: { usuario_tecnico: { max: 2, ventanaMs: 60_000 } },
    });
    expect(limitador.consumir("usuario_tecnico", "1", 0)).toEqual({ ok: true });
    expect(limitador.consumir("usuario_tecnico", "1", 10_000)).toEqual({ ok: true });
    expect(limitador.consumir("usuario_tecnico", "1", 15_500)).toEqual({
      ok: false,
      reintentarEnSegundos: 45,
    });
    // Otro actor u otro grupo no se ven afectados.
    expect(limitador.consumir("usuario_tecnico", "2", 15_500)).toEqual({ ok: true });
    expect(limitador.consumir("exportacion", "1", 15_500)).toEqual({ ok: true });
    // Al vencer la ventana se vuelve a permitir.
    expect(limitador.consumir("usuario_tecnico", "1", 60_000)).toEqual({ ok: true });
  });

  it("acota el número de entradas en memoria conservando las usadas más recientemente", () => {
    const limitador = crearLimitadorOperaciones({
      cuotas: { exportacion: { max: 1, ventanaMs: 60_000 } },
      maxEntradas: 2,
    });
    expect(limitador.consumir("exportacion", "a", 0)).toEqual({ ok: true });
    expect(limitador.consumir("exportacion", "b", 0)).toEqual({ ok: true });
    // Tocar "a" lo renueva como más reciente; al entrar "c", sale "b".
    expect(limitador.consumir("exportacion", "a", 1_000)).toEqual({
      ok: false,
      reintentarEnSegundos: 59,
    });
    expect(limitador.consumir("exportacion", "c", 1_000)).toEqual({ ok: true });
    expect(limitador.consumir("exportacion", "a", 2_000).ok).toBe(false);
    expect(limitador.consumir("exportacion", "b", 2_000)).toEqual({ ok: true });
  });

  it("clasifica las rutas costosas y conserva las cuotas por defecto acordadas", () => {
    expect(LIMITES_OPERACION_DEFECTO).toEqual({
      exportacion: { max: 20, ventanaMs: VENTANA_OPERACION_MS },
      informe_unificado: { max: 15, ventanaMs: VENTANA_OPERACION_MS },
      anexo_subida: { max: 30, ventanaMs: VENTANA_OPERACION_MS },
      e2e: { max: 15, ventanaMs: VENTANA_OPERACION_MS },
      usuario_tecnico: { max: 10, ventanaMs: VENTANA_OPERACION_MS },
    });
    expect(grupoDeOperacion("GET", "/api/expedientes/exportar.xlsx")).toBe("exportacion");
    expect(grupoDeOperacion("GET", "/api/busqueda/exportar")).toBe("exportacion");
    expect(grupoDeOperacion("GET", "/api/expedientes/tecnica/exportar.xlsx")).toBe("exportacion");
    expect(grupoDeOperacion("GET", "/api/busqueda/informe-unificado")).toBe("informe_unificado");
    expect(grupoDeOperacion("POST", "/api/expedientes/:id/anexos")).toBe("anexo_subida");
    expect(grupoDeOperacion("POST", "/api/expedientes/:id/e2e/exportar")).toBe("e2e");
    expect(grupoDeOperacion("POST", "/api/expedientes/:id/e2e/json")).toBe("e2e");
    expect(grupoDeOperacion("POST", "/api/usuarios-tecnicos")).toBe("usuario_tecnico");
    expect(grupoDeOperacion("GET", "/api/expedientes")).toBeUndefined();
    expect(grupoDeOperacion("GET", "/api/expedientes/:id/anexos")).toBeUndefined();
  });
});

function dbFalsa(): Kysely<Database> {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () =>
        new (class extends DummyDriver {
          override async acquireConnection(): Promise<DatabaseConnection> {
            return {
              executeQuery: async <R>(consulta: { parameters: readonly unknown[] }) => {
                const segundo = consulta.parameters.some(
                  (p) => String(p).includes("prueba02") || p === 2,
                );
                const id = segundo ? 2 : 1;
                return {
                  rows: [
                    {
                      id,
                      email: `prueba0${id}@ejemplo.invalid`,
                      nombre: `Persona Prueba0${id}`,
                      id_lanzadera: id,
                      usuario_red: `u${id}`,
                    },
                  ] as R[],
                };
              },
              streamQuery: (await super.acquireConnection()).streamQuery,
            };
          }
        })(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

describe("Integración de límites en buildApp", () => {
  it("responde 429 con Retry-After por actor (sin penalizar a otro en la misma IP) y recupera al avanzar el reloj", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256" };
    let tiempo = new Date("2026-12-29T10:00:00Z").getTime();

    const b64u = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const firmar = (sub: string, correo: string) => {
      const iat = Math.floor(tiempo / 1000);
      const cabecera = b64u({ alg: "ES256", typ: "JWT", kid: "k1" });
      const carga = b64u({
        v: 1,
        iss: "lanzadera",
        aud: "expedientes",
        sub,
        jti: `jti-${sub}-${tiempo}`,
        iat,
        exp: iat + 60,
        correo,
        usuario_red: `u${sub}`,
        nombre: `Persona Prueba0${sub}`,
        admin_general: false,
        permisos: {
          ...NINGUN_PERMISO,
          EsUsuarioAdministrador: true,
        },
      });
      const firma = sign("sha256", Buffer.from(`${cabecera}.${carga}`), {
        key: privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      return `${cabecera}.${carga}.${firma}`;
    };

    const app = await buildApp({
      commit: "test",
      db: dbFalsa(),
      sessionSecret: "0123456789abcdef0123456789abcdef",
      ahora: () => new Date(tiempo),
      lanzadera: { jwks: { keys: [jwk] }, suplantacionPermitida: false },
      limitesOperacion: {
        cuotas: {
          exportacion: { max: 2, ventanaMs: 60_000 },
          anexo_subida: { max: 1, ventanaMs: 60_000 },
        },
      },
    });
    apps.push(app);

    const pase1 = firmar("1", "prueba01@ejemplo.invalid");
    const pase2 = firmar("2", "prueba02@ejemplo.invalid");

    // Dos peticiones con parámetros inválidos (400) consumen las 2 plazas del actor 1 en `exportacion`.
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({
        method: "GET",
        url: "/api/busqueda/exportar?ids=no-valido",
        headers: { "x-lanzadera-pase": pase1 },
      });
      expect(r.statusCode).toBe(400);
    }

    // La tercera en otra ruta del mismo grupo devuelve 429 con Retry-After.
    tiempo += 10_000;
    const bloqueada = await app.inject({
      method: "GET",
      url: "/api/expedientes/tecnica/exportar.xlsx?estado=no",
      headers: { "x-lanzadera-pase": pase1 },
    });
    expect(bloqueada.statusCode).toBe(429);
    expect(bloqueada.headers["retry-after"]).toBe("50");
    expect(bloqueada.json()).toEqual({ error: MENSAJE_LIMITE_OPERACION });

    // Otro actor desde la misma IP no queda bloqueado.
    const otroActor = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?ids=no-valido",
      headers: { "x-lanzadera-pase": pase2 },
    });
    expect(otroActor.statusCode).toBe(400);

    // Una petición rechazada por falta de origen (403) no consume la cuota de `anexo_subida`.
    const sinOrigen = await app.inject({
      method: "POST",
      url: "/api/expedientes/1/anexos?nombre=doc.pdf",
      headers: { "x-lanzadera-pase": pase1, "content-type": "application/octet-stream" },
      payload: Buffer.from("x"),
    });
    expect(sinOrigen.statusCode).toBe(403);

    const primeraSubida = await app.inject({
      method: "POST",
      url: "/api/expedientes/1/anexos?nombre=doc.pdf",
      headers: {
        "x-lanzadera-pase": pase1,
        "sec-fetch-site": "same-origin",
        "content-type": "application/octet-stream",
      },
      payload: Buffer.from("x"),
    });
    // Sin almacén configurado responde 503, pero consumió su plaza (1/1).
    expect(primeraSubida.statusCode).toBe(503);

    const segundaSubida = await app.inject({
      method: "POST",
      url: "/api/expedientes/1/anexos?nombre=doc.pdf",
      headers: {
        "x-lanzadera-pase": pase1,
        "sec-fetch-site": "same-origin",
        "content-type": "application/octet-stream",
      },
      payload: Buffer.from("x"),
    });
    expect(segundaSubida.statusCode).toBe(429);
    expect(segundaSubida.headers["retry-after"]).toBe("60");

    // Al avanzar la ventana 60 s desde el inicio, el actor 1 vuelve a tener cuota en `exportacion`.
    tiempo += 50_000;
    const pase1Nuevo = firmar("1", "prueba01@ejemplo.invalid");
    const recuperada = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?ids=no-valido",
      headers: { "x-lanzadera-pase": pase1Nuevo },
    });
    expect(recuperada.statusCode).toBe(400);
  });
});
