import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { crearApp, LUCIA, limpiarSuplantaciones, SESSION_SECRET, sesionDe } from "./helpers.js";

const MARTA = "persona.prueba01@ejemplo.invalid";
const JORGE = "persona.prueba26@ejemplo.invalid";
const MOTIVO = "Incidencia: no ve la tesela de Condor";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";
const CARGO_PRUEBA = "Cargo cambiado por la prueba";

let app: FastifyInstance;
let db: Kysely<Database>;
let ahora: Date;

const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  instancia.put("/api/pruebas/cargo", async (request) => {
    await db
      .updateTable("usuarios")
      .set({ cargo: CARGO_PRUEBA })
      .where("id", "=", request.identidad?.efectivoId ?? 0)
      .execute();
    return { ok: true };
  });
};

beforeEach(async () => {
  await limpiarSuplantaciones();
  ahora = new Date("2026-12-14T10:00:00Z");
  db = createDb(loadDatabaseUrl());
  app = await crearApp(() => ahora, undefined, [rutasDePrueba]);
});
afterEach(async () => {
  await sql`drop trigger if exists falla_auditoria on lanzadera.auditoria`.execute(db);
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
const cargoDe = async (email: string) =>
  (
    await db
      .selectFrom("usuarios")
      .select("cargo")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).cargo;
const cuenta = async (tabla: "suplantaciones" | "auditoria" | "avisos_usuario") =>
  (await db.selectFrom(tabla).selectAll().execute()).length;

type H = { cookie: string } & Record<string, string>;
const iniciar = (headers: H, cuerpo: object) =>
  app.inject({ method: "POST", url: "/api/suplantacion", headers, payload: cuerpo });
const actuar = (headers: H) =>
  app.inject({
    method: "POST",
    url: "/api/suplantacion/actuar",
    headers,
    payload: { motivo: MOTIVO_ACTUAR },
  });
const get = (headers: H, url: string) => app.inject({ method: "GET", url, headers });
const put = (headers: H) => app.inject({ method: "PUT", url: "/api/pruebas/cargo", headers });

async function martaVeComoLucia(minutos = 30) {
  const headers = await sesionDe(app, MARTA);
  const lucia = await idDe(LUCIA);
  const res = await iniciar(headers, { sujetoId: lucia, motivo: MOTIVO, minutos });
  expect(res.statusCode).toBe(201);
  return { headers, lucia };
}
const confirmar = (h: H): H => ({ ...h, "x-confirmar-actuar": "1" });

describe("1. escritura y auditoría atómicas", () => {
  it("si la auditoría falla, el PUT en actuar responde 500 y los datos no cambian", async () => {
    const { headers, lucia } = await martaVeComoLucia();
    await actuar(headers);
    await sql`create function lanzadera.falla_auditoria() returns trigger language plpgsql as $$ begin raise exception 'auditoria caida'; end $$`.execute(
      db,
    );
    await sql`create trigger falla_auditoria before insert on lanzadera.auditoria for each row execute function lanzadera.falla_auditoria()`.execute(
      db,
    );
    const cargoAntes = await cargoDe(LUCIA);
    const avisosAntes = await cuenta("avisos_usuario");

    const res = await put(confirmar(headers));
    expect(res.statusCode).toBe(500);
    expect(await cargoDe(LUCIA)).toBe(cargoAntes);
    expect(await cuenta("avisos_usuario")).toBe(avisosAntes);
    expect(lucia).toBeGreaterThan(0);
  });

  it("con la auditoría sana la escritura deja fila completa y aviso", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    const res = await put(confirmar(headers));
    expect(res.statusCode).toBe(200);
    expect(await cargoDe(LUCIA)).toBe(CARGO_PRUEBA);
    const filas = await db
      .selectFrom("auditoria")
      .selectAll()
      .where("ruta", "=", "/api/pruebas/cargo")
      .execute();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ metodo: "PUT", resultado: 200 });
    expect(await cuenta("avisos_usuario")).toBe(1);
  });
});

describe("2. doble inicio concurrente", () => {
  it("dos inicios en paralelo dan 201 y 409 y dejan una sola fila", async () => {
    const headers = await sesionDe(app, MARTA);
    const cuerpo = { sujetoId: await idDe(LUCIA), motivo: MOTIVO, minutos: 30 };
    const [a, b] = await Promise.all([iniciar(headers, cuerpo), iniciar(headers, cuerpo)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect(await cuenta("suplantaciones")).toBe(1);
  });
});

describe("3. X-Confirmar-Actuar sin actuar activo", () => {
  it("tras caducar, una escritura con la cabecera responde 409 y no cambia nada", async () => {
    const { headers } = await martaVeComoLucia(15);
    await actuar(headers);
    ahora = new Date(ahora.getTime() + 16 * 60_000);
    const res = await put(confirmar(headers));
    expect(res.statusCode).toBe(409);
    expect(await cargoDe(MARTA)).not.toBe(CARGO_PRUEBA);
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
  });

  it("fuera de una suplantación la cabecera también se rechaza con 409", async () => {
    const headers = await sesionDe(app, MARTA);
    const res = await put(confirmar(headers));
    expect(res.statusCode).toBe(409);
    expect(await cargoDe(MARTA)).not.toBe(CARGO_PRUEBA);
  });
});

describe("4. login durante una suplantación", () => {
  it.each(["ver", "actuar"])(
    "el login en modo %s responde 409; salir sigue permitido",
    async (modo) => {
      const { headers } = await martaVeComoLucia();
      if (modo === "actuar") await actuar(headers);
      const cabeceras = modo === "actuar" ? confirmar(headers) : headers;
      const antes = await cuenta("suplantaciones");
      const res = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: cabeceras,
        payload: { email: JORGE, password: "CONTRASENA-DE-PRUEBA" },
      });
      expect(res.statusCode).toBe(409);
      expect(res.cookies).toEqual([]);
      expect(await cuenta("suplantaciones")).toBe(antes);
      const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers });
      expect(out.statusCode).toBe(204);
    },
  );
});

describe("5. validación del motivo", () => {
  it.each([
    ["NUL", "Motivo válido\u0000 con NUL"],
    ["salto de línea", "Motivo válido\ncon salto"],
    ["solo espacios de ancho cero", "\u200B".repeat(12)],
  ])("rechaza un motivo con %s (400)", async (_n, motivo) => {
    const headers = await sesionDe(app, MARTA);
    const res = await iniciar(headers, { sujetoId: await idDe(LUCIA), motivo, minutos: 30 });
    expect(res.statusCode).toBe(400);
    expect(await cuenta("suplantaciones")).toBe(0);
  });

  it("rechaza también el segundo motivo con caracteres de control", async () => {
    const { headers } = await martaVeComoLucia();
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: "Motivo válido\u0000 con NUL" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("6. avisos", () => {
  it("la persona vista ve el aviso tras una escritura actuando y puede marcarlo leído", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    await put(confirmar(headers));
    await app.inject({ method: "POST", url: "/api/suplantacion/salir", headers });

    const lucia = await sesionDe(app, LUCIA);
    const lista = await get(lucia, "/api/avisos");
    expect(lista.statusCode).toBe(200);
    const cuerpo = lista.json();
    expect(cuerpo.noLeidos).toBe(1);
    expect(cuerpo.avisos).toHaveLength(1);
    expect(cuerpo.avisos[0]).toMatchObject({
      leido: false,
      momento: "2026-12-14T10:00:00.000Z",
      texto: `Persona Prueba01 realizó PUT /api/pruebas/cargo actuando como tú. Motivo: ${MOTIVO_ACTUAR}`,
    });

    const id = cuerpo.avisos[0].id;
    const marca = await app.inject({
      method: "POST",
      url: `/api/avisos/${id}/leido`,
      headers: lucia,
    });
    expect(marca.statusCode).toBe(204);
    const despues = (await get(lucia, "/api/avisos")).json();
    expect(despues.noLeidos).toBe(0);
    expect(despues.avisos[0].leido).toBe(true);
  });

  it("otra persona no puede marcarlo leído (404) y el aviso sigue sin leer", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    await put(confirmar(headers));
    const [{ id }] = (await db.selectFrom("avisos_usuario").select("id").execute()) as [
      { id: number },
    ];
    const jorge = await sesionDe(app, JORGE);
    const res = await app.inject({
      method: "POST",
      url: `/api/avisos/${id}/leido`,
      headers: jorge,
    });
    expect(res.statusCode).toBe(404);
    expect((await db.selectFrom("avisos_usuario").select("leido").execute())[0]?.leido).toBe(false);
    expect((await get(jorge, "/api/avisos")).json()).toEqual({ avisos: [], noLeidos: 0 });
  });

  it("sin sesión responde 401", async () => {
    expect((await app.inject({ method: "GET", url: "/api/avisos" })).statusCode).toBe(401);
  });

  it("mientras suplanta, la lista está vacía aunque la persona vista tenga avisos", async () => {
    const { headers, lucia } = await martaVeComoLucia();
    await db
      .insertInto("avisos_usuario")
      .values({ usuario_id: lucia, momento: ahora, texto: "aviso de Lucía" })
      .execute();
    const res = await get(headers, "/api/avisos");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ avisos: [], noLeidos: 0 });
  });
});

describe("7. estáticos sin BD", () => {
  it("GET / con cookie de suplantación es 200 y no audita; GET /api/me sí", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lanzadera-web-"));
    await writeFile(join(dir, "index.html"), "<html>spa</html>");
    const conWeb = await buildApp({
      commit: "test",
      db: createDb(loadDatabaseUrl()),
      sessionSecret: SESSION_SECRET,
      webRoot: dir,
      ahora: () => ahora,
    });
    try {
      const { headers } = await martaVeComoLucia();
      const antes = await cuenta("auditoria");
      const raiz = await conWeb.inject({ method: "GET", url: "/", headers });
      expect(raiz.statusCode).toBe(200);
      const spa = await conWeb.inject({ method: "GET", url: "/admin/suplantaciones", headers });
      expect(spa.statusCode).toBe(200);
      expect(await cuenta("auditoria")).toBe(antes);
      await conWeb.inject({ method: "GET", url: "/api/me", headers });
      expect(await cuenta("auditoria")).toBe(antes + 1);
    } finally {
      await conWeb.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("8. hora del servidor", () => {
  it("/api/me incluye ahora", async () => {
    const res = await get(await sesionDe(app, MARTA), "/api/me");
    expect(res.json().ahora).toBe("2026-12-14T10:00:00.000Z");
  });
});

describe("9. evento de caducidad", () => {
  it("la fila de caducidad lleva el marcador SISTEMA/caducidad, no la petición que la dispara", async () => {
    const { headers } = await martaVeComoLucia(15);
    ahora = new Date(ahora.getTime() + 16 * 60_000);
    await get(headers, "/api/me");
    const fila = (await db.selectFrom("auditoria").selectAll().execute()).find(
      (a) => a.detalle.evento === "caducada",
    );
    expect(fila).toMatchObject({ metodo: "SISTEMA", ruta: "caducidad" });
  });
});

describe("10. el control no depende de cómo se escriba la ruta", () => {
  it("en modo ver, un PUT a /%61pi/... (= /api/...) se rechaza con 403 y no cambia nada", async () => {
    const { headers } = await martaVeComoLucia();
    const res = await app.inject({ method: "PUT", url: "/%61pi/pruebas/cargo", headers });
    expect(res.statusCode).toBe(403);
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
  });

  it("en modo ver, una escritura fuera de /api también se rechaza con 403", async () => {
    const { headers } = await martaVeComoLucia();
    const res = await app.inject({ method: "POST", url: "/fuera-de-api", headers });
    expect(res.statusCode).toBe(403);
  });
});
