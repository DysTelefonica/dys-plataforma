import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_INTENTOS_IP } from "../src/server/auth.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { SOLO_LECTURA } from "../src/server/suplantacion.js";
import {
  contrasenaDe,
  crearApp,
  DESCONOCIDA,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  ponerPersona,
  sesionDe,
} from "./helpers.js";

const MOTIVO = "Incidencia: no ve la tesela de Condor";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";

let app: FastifyInstance;
let db: Kysely<Database>;
let ahora: Date;

const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  instancia.put("/api/pruebas/cargo", async () => ({ ok: true }));
};

beforeEach(async () => {
  await limpiarSuplantaciones();
  ahora = new Date("2026-12-14T10:00:00Z");
  db = createDb(loadDatabaseUrl());
  app = await crearApp(() => ahora, undefined, [rutasDePrueba]);
});
afterEach(async () => {
  await sql`drop trigger if exists falla_auditoria on lanzadera.auditoria`.execute(db);
  await sql`drop trigger if exists falla_auditoria on lanzadera.auditoria_resultados`.execute(db);
  await sql`drop function if exists lanzadera.falla_auditoria()`.execute(db);
  await app.close();
  await db.destroy();
});

const idDe = async (email: string) =>
  (
    await db
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id;
const cuenta = async (tabla: "suplantaciones" | "auditoria" | "avisos_usuario") =>
  (await db.selectFrom(tabla).selectAll().execute()).length;

type H = { cookie: string } & Record<string, string>;
const iniciar = async (headers: H) =>
  app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers,
    payload: { sujetoId: await idDe(LUCIA), motivo: MOTIVO, minutos: 30 },
  });
const actuar = (headers: H) =>
  app.inject({
    method: "POST",
    url: "/api/suplantacion/actuar",
    headers,
    payload: { motivo: MOTIVO_ACTUAR },
  });
const salir = (headers: H) =>
  app.inject({ method: "POST", url: "/api/suplantacion/salir", headers });
const me = async (headers: H) =>
  (await app.inject({ method: "GET", url: "/api/me", headers })).json();
const confirmar = (h: H): H => ({ ...h, "x-confirmar-actuar": "1" });

async function fallaAuditoria(tabla: "auditoria" | "auditoria_resultados") {
  await sql`create function lanzadera.falla_auditoria() returns trigger language plpgsql as $$ begin raise exception 'auditoria caida'; end $$`.execute(
    db,
  );
  await sql
    .raw(
      `create trigger falla_auditoria before insert on lanzadera.${tabla} for each row execute function lanzadera.falla_auditoria()`,
    )
    .execute(db);
}

async function martaVeComoLucia() {
  const headers = await sesionDe(app, MARTA);
  expect((await iniciar(headers)).statusCode).toBe(201);
  return headers;
}

describe("1. inicio, actuar y salir atómicos con su auditoría", () => {
  it("si la auditoría de inicio falla, el inicio responde 500 y no queda suplantación", async () => {
    const headers = await sesionDe(app, MARTA);
    await fallaAuditoria("auditoria");
    const res = await iniciar(headers);
    expect(res.statusCode).toBe(500);
    expect(await cuenta("suplantaciones")).toBe(0);
    const datos = await me(headers);
    expect(datos.suplantacion).toBeNull();
    expect(datos.usuario.email).toBe(MARTA);
  });

  it("con la auditoría sana el inicio deja una fila 'inicio' con resultado 201", async () => {
    const headers = await sesionDe(app, MARTA);
    expect((await iniciar(headers)).statusCode).toBe(201);
    const filas = await db
      .selectFrom("auditoria")
      .selectAll()
      .where("ruta", "=", "/api/suplantacion")
      .execute();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ metodo: "POST", resultado: 201 });
    expect(filas[0]?.detalle).toMatchObject({ evento: "inicio", modo: "ver" });
  });

  it("si falla anotar el evento de actuar, responde 500 y sigue en modo ver", async () => {
    const headers = await martaVeComoLucia();
    await fallaAuditoria("auditoria_resultados");
    expect((await actuar(headers)).statusCode).toBe(500);
    const fila = await db.selectFrom("suplantaciones").selectAll().executeTakeFirstOrThrow();
    expect(fila.modo_actuar_desde).toBeNull();
    expect((await me(headers)).suplantacion.modo).toBe("ver");
  });

  it("si falla anotar el evento de salir, responde 500 y la suplantación sigue activa", async () => {
    const headers = await martaVeComoLucia();
    await fallaAuditoria("auditoria_resultados");
    expect((await salir(headers)).statusCode).toBe(500);
    const fila = await db.selectFrom("suplantaciones").selectAll().executeTakeFirstOrThrow();
    expect(fila.fin_real).toBeNull();
    expect((await me(headers)).suplantacion).not.toBeNull();
  });

  it("si falla anotar el cierre de sesión, responde 500 y ni la suplantación ni la sesión se cierran", async () => {
    const headers = await martaVeComoLucia();
    await fallaAuditoria("auditoria_resultados");
    const res = await app.inject({ method: "POST", url: "/api/auth/logout", headers });
    expect(res.statusCode).toBe(500);
    const fila = await db.selectFrom("suplantaciones").selectAll().executeTakeFirstOrThrow();
    expect(fila.fin_real).toBeNull();
    expect((await me(headers)).suplantacion).not.toBeNull();
  });
});

describe("2. rechazos previos al manejador con la auditoría caída", () => {
  it("el rechazo de solo lectura sigue siendo 403", async () => {
    const headers = await martaVeComoLucia();
    await fallaAuditoria("auditoria");
    const res = await app.inject({ method: "PUT", url: "/api/pruebas/cargo", headers });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: SOLO_LECTURA });
  });

  it("la falta de confirmación en actuar sigue siendo 428", async () => {
    const headers = await martaVeComoLucia();
    expect((await actuar(headers)).statusCode).toBe(200);
    await fallaAuditoria("auditoria");
    const res = await app.inject({ method: "PUT", url: "/api/pruebas/cargo", headers });
    expect(res.statusCode).toBe(428);
    expect(res.json()).toEqual({
      error: "Confirme la acción: falta la cabecera X-Confirmar-Actuar.",
    });
  });
});

describe("3. revocación al perder el rol de administración", () => {
  const comprobarRevocada = async (headers: H, usuarioEsperado: string) => {
    const datos = await me(headers);
    expect(datos.suplantacion).toBeNull();
    expect(datos.usuario.email).toBe(usuarioEsperado);
    const fila = await db.selectFrom("suplantaciones").selectAll().executeTakeFirstOrThrow();
    expect(fila.finalizada_por).toBe("revocada");
    expect(fila.fin_real).not.toBeNull();
    const evento = await db
      .selectFrom("auditoria")
      .selectAll()
      .where("metodo", "=", "SISTEMA")
      .executeTakeFirstOrThrow();
    expect(evento).toMatchObject({ ruta: "revocada", suplantacion_id: fila.id });
    expect(evento.detalle).toMatchObject({ evento: "revocada" });
  };

  it("si la persona que suplanta deja de ser admin, la siguiente petición la revoca", async () => {
    const headers = await martaVeComoLucia();
    await ponerPersona(MARTA, { esadministrador: "No" });
    await comprobarRevocada(headers, MARTA);
  });

  it("si el sujeto pasa a ser admin, la siguiente petición la revoca", async () => {
    const headers = await martaVeComoLucia();
    await ponerPersona(LUCIA, { esadministrador: "Sí" });
    await comprobarRevocada(headers, MARTA);
  });
});

describe("4. avisos durante una suplantación", () => {
  it.each(["ver", "actuar"])("marcar un aviso como leído en modo %s responde 409", async (modo) => {
    const headers = await martaVeComoLucia();
    if (modo === "actuar") expect((await actuar(headers)).statusCode).toBe(200);
    const aviso = await db
      .insertInto("avisos_usuario")
      .values({ usuario_id: await idDe(LUCIA), momento: ahora, texto: "Aviso de prueba" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const avisosAntes = await cuenta("avisos_usuario");
    const res = await app.inject({
      method: "POST",
      url: `/api/avisos/${aviso.id}/leido`,
      headers: modo === "actuar" ? confirmar(headers) : headers,
    });
    expect(res.statusCode).toBe(409);
    expect(await cuenta("avisos_usuario")).toBe(avisosAntes);
    const fila = await db
      .selectFrom("avisos_usuario")
      .select("leido")
      .where("id", "=", aviso.id)
      .executeTakeFirstOrThrow();
    expect(fila.leido).toBe(false);
  });
});

describe("5. límite de intentos de login por IP", () => {
  // Encadena MAX_INTENTOS_IP + 5 logins con Argon2: hasta 10,8 s medidos en local.
  it("los logins correctos no cuentan: muchas personas tras la misma IP (Citrix) entran sin 429", {
    timeout: 30_000,
  }, async () => {
    for (let i = 1; i <= MAX_INTENTOS_IP + 5; i++) {
      const r = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: "10.9.9.9",
        payload: { email: MARTA, password: contrasenaDe(MARTA) },
      });
      expect(r.statusCode).toBe(204);
    }
  });

  const intento = (remoteAddress: string, email = DESCONOCIDA) =>
    app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress,
      payload: { email, password: "NO-USAR-90dde-xxxxxx" },
    });

  it("superado el máximo de fallos desde una IP da 429 y otra IP no se ve afectada", async () => {
    for (let i = 1; i <= MAX_INTENTOS_IP; i++) {
      expect((await intento("10.0.0.1")).statusCode).toBe(401);
    }
    const limite = await intento("10.0.0.1");
    expect(limite.statusCode).toBe(429);
    const otraCuenta = await intento("10.0.0.1", MARTA);
    expect(otraCuenta.statusCode).toBe(429);
    expect(otraCuenta.json()).toEqual(limite.json());
    expect((await intento("10.0.0.2")).statusCode).toBe(401);
    expect((await login(app, MARTA)).statusCode).toBe(204);
  });

  it("una ráfaga concurrente de fallos no supera el máximo por IP", async () => {
    const rs = await Promise.all(
      Array.from({ length: MAX_INTENTOS_IP + 10 }, () => intento("10.0.0.7")),
    );
    expect(rs.filter((r) => r.statusCode === 429)).toHaveLength(10);
  });

  it("pasada la ventana de 15 minutos vuelve a aceptar intentos", async () => {
    for (let i = 1; i <= MAX_INTENTOS_IP; i++) await intento("10.0.0.1");
    expect((await intento("10.0.0.1")).statusCode).toBe(429);
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1000);
    expect((await intento("10.0.0.1")).statusCode).toBe(401);
  });
});
