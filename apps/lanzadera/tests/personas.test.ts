import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_INTENTOS_IP } from "../src/server/auth.js";
import {
  conBd,
  contrasenaNueva,
  correoNuevo,
  crearApp,
  IVAN,
  JORGE,
  LUCIA,
  login,
  MARTA,
  nombreNuevo,
  obligatorios,
  sesionDe,
} from "./helpers.js";

const sha = (token: string) => createHash("sha256").update(token).digest("hex");
const HORA = 60 * 60 * 1000;
const GENERICO = {
  error: "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.",
};

let app: FastifyInstance;
let ahora: Date;

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  app = await crearApp(() => ahora);
});
afterEach(() => app.close());

/** Todo lo que puede cambiar una petición de esta pantalla: tras un rechazo, nada. */
async function foto() {
  return conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    legacy: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(db)
    ).rows,
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    sesiones: await db.selectFrom("sesiones").selectAll().orderBy("id").execute(),
  }));
}

const auditoria = () =>
  conBd((db) => db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute());

const idDe = (correo: string) =>
  conBd(
    async (db) =>
      (
        await db
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", correo)
          .executeTakeFirstOrThrow()
      ).id,
  );

const filasLegacy = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<
          Record<string, unknown>
        >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones WHERE lower(btrim(correousuario)) = ${correo}`.execute(
          db,
        )
      ).rows,
  );

/** La fecha de alta tal como está guardada, sin pasar por la zona del proceso. */
const fechaAltaDe = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{ alta: string }>`SELECT fechaalta::text AS alta
          FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${correo}`.execute(db)
      ).rows[0]?.alta,
  );

const insertarLegacy = (
  correo: string,
  {
    activado = -1,
    fechabaja = null,
    fechabloqueo = null,
  }: Record<string, number | Date | null> = {},
) =>
  conBd((db) =>
    sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
       esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta,
       paratareasprogramadas, fechabaja, fechabloqueo)
      VALUES (${correo}, 'Nombre del legacy', ${activado}, 0, 0, 'No', -1, 0, 0, 0, ${fechabaja}, ${fechabloqueo})`.execute(
      db,
    ),
  );

const alta = (cookie: string, payload: object | undefined, headers: Record<string, string> = {}) =>
  app.inject({
    method: "POST",
    url: "/api/admin/personas",
    headers: { cookie, ...headers },
    payload,
  });
const enlace = (cookie: string | undefined, id: number | string) =>
  app.inject({
    method: "POST",
    url: `/api/admin/personas/${id}/enlace`,
    headers: cookie ? { cookie } : {},
  });
const acceso = (payload: object, remoteAddress?: string) =>
  app.inject({
    method: "POST",
    url: "/api/acceso",
    payload,
    ...(remoteAddress ? { remoteAddress } : {}),
  });

/** Registra a una persona nueva como Marta y devuelve sus datos. */
async function registrar() {
  const { cookie } = await sesionDe(app, MARTA);
  const correo = correoNuevo();
  const nombre = nombreNuevo();
  const res = await alta(cookie, { correo, nombre, ...obligatorios() });
  expect(res.statusCode).toBe(201);
  return { cookie, correo, nombre, id: res.json().id as number };
}

async function crearEnlace(cookie: string, id: number) {
  const res = await enlace(cookie, id);
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; expiraEn: string };
}

describe("S1 · registrar a una persona", () => {
  it("crea la fila del legacy y la cuenta, con el correo y el nombre normalizados", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    const nombre = nombreNuevo();
    const yo = await idDe(MARTA);
    const antes = await foto();

    const res = await alta(cookie, {
      correo: `  ${correo.toUpperCase()}  `,
      nombre: `  ${nombre}  `,
      ...obligatorios(),
    });
    expect(res.statusCode).toBe(201);
    const id = await idDe(correo);
    expect(res.json()).toEqual({ id, correo, nombre });

    const filas = await filasLegacy(correo);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      correousuario: correo,
      nombre,
      activado: -1,
      esadministrador: "No",
      tienequecambiarlacontrasenia: -1,
      usuarioimborrable: 0,
      permisosasignados: 0,
      passwordnuncacaduca: 0,
      mantenerlanzaderaabierta: -1,
      observaciones: `Usuario dado de Registrar por ${MARTA}`,
      paratareasprogramadas: 0,
      fechabaja: null,
      fechabloqueo: null,
      password: null,
      passincialplana: null,
    });
    expect(filas[0]?.id).toEqual(expect.any(Number));
    expect(await fechaAltaDe(correo)).toBe("2030-03-01 11:00:00");

    const despues = await foto();
    const cuenta = despues.usuarios.find((u) => u.id === id);
    expect(cuenta).toMatchObject({ email: correo, nombre, cargo: "", fallos_login: 0 });
    expect(cuenta?.contrasena_desde).toEqual(ahora);
    expect(cuenta?.bloqueado_hasta).toBeNull();
    expect(cuenta?.password_hash).toMatch(/^\$argon2/);
    // Nadie conoce esa contraseña: ni una cualquiera ni la del nombre entran.
    expect((await login(app, correo, nombre + nombre)).statusCode).toBe(401);
    // Solo cambian las dos tablas de personas y la auditoría.
    expect(despues.usuarios.filter((u) => u.id !== id)).toEqual(antes.usuarios);
    expect(despues.legacy.filter((f) => f.correousuario !== correo)).toEqual(antes.legacy);
    expect(despues.enlaces).toEqual(antes.enlaces);

    const filasAuditoria = despues.auditoria.slice(antes.auditoria.length);
    expect(filasAuditoria).toHaveLength(1);
    expect(filasAuditoria[0]).toMatchObject({
      actor_id: yo,
      accion: "persona_registrada",
      sujeto_id: id,
    });
    expect(filasAuditoria[0]?.momento).toEqual(ahora);
    const texto = JSON.stringify(filasAuditoria);
    for (const secreto of [correo, nombre, cuenta?.password_hash ?? "?"]) {
      expect(texto).not.toContain(secreto);
    }
  });

  it("dos personas registradas no comparten contraseña inutilizable", async () => {
    const a = await registrar();
    const b = await registrar();
    const filas = await foto();
    const hashes = filas.usuarios
      .filter((u) => [a.id, b.id].includes(u.id))
      .map((u) => u.password_hash);
    expect(new Set(hashes).size).toBe(2);
  });

  it("si la persona está activa en el legacy sin cuenta, crea solo la cuenta y no toca su fila", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    await insertarLegacy(correo.toUpperCase());
    const antes = await foto();
    const nombre = nombreNuevo();

    const res = await alta(cookie, { correo, nombre });
    expect(res.statusCode).toBe(201);
    const despues = await foto();
    expect(despues.legacy).toEqual(antes.legacy);
    const cuenta = despues.usuarios.find((u) => u.email === correo);
    expect(cuenta).toMatchObject({ nombre, cargo: "" });
    expect(despues.auditoria).toHaveLength(antes.auditoria.length + 1);
  });

  it.each([
    ["sin correo", { nombre: "Alguien" }],
    ["con un correo vacío", { correo: "   ", nombre: "Alguien" }],
    ["con un correo no válido", { correo: "sin-arroba", nombre: "Alguien" }],
    [
      "con un correo de más de 254 caracteres",
      { correo: `${"a".repeat(250)}@ejemplo.invalid`, nombre: "Alguien" },
    ],
    ["sin nombre", { correo: "x@ejemplo.invalid" }],
    ["con un nombre en blanco", { correo: "x@ejemplo.invalid", nombre: "   " }],
    [
      "con un nombre de más de 200 caracteres",
      { correo: "x@ejemplo.invalid", nombre: "n".repeat(201) },
    ],
    ["con un correo que no es texto", { correo: 7, nombre: "Alguien" }],
    ["sin cuerpo", undefined],
  ])("rechaza con 400 una petición %s y no cambia nada", async (_caso, payload) => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    const res = await alta(cookie, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toEqual(expect.any(String));
    expect(await foto()).toEqual(antes);
  });

  it("admite un nombre de 200 caracteres", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const res = await alta(cookie, {
      correo: correoNuevo(),
      nombre: "n".repeat(200),
      ...obligatorios(),
    });
    expect(res.statusCode).toBe(201);
  });

  it("sin sesión responde 401 y una persona que no es administradora, 403; no cambia nada", async () => {
    const { cookie } = await sesionDe(app, JORGE);
    const antes = await foto();
    const payload = { correo: correoNuevo(), nombre: nombreNuevo() };
    const sinSesion = await app.inject({ method: "POST", url: "/api/admin/personas", payload });
    expect(sinSesion.statusCode).toBe(401);
    expect((await alta(cookie, payload)).statusCode).toBe(403);
    expect(await foto()).toEqual(antes);
  });

  it("durante «Ver como» y «Actuar como» responde 403 y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const sujetoId = await idDe(LUCIA);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId, motivo: "Comprobar el alta de personas", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const payload = { correo: correoNuevo(), nombre: nombreNuevo() };
    const antes = await foto();
    expect((await alta(cookie, payload)).statusCode).toBe(403);
    expect((await enlace(cookie, sujetoId)).statusCode).toBe(403);

    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir el error con su perfil" },
    });
    expect(actuar.statusCode).toBe(200);
    const confirmar = { "x-confirmar-actuar": "1" };
    expect((await alta(cookie, payload, confirmar)).statusCode).toBe(403);
    const conEnlace = await app.inject({
      method: "POST",
      url: `/api/admin/personas/${sujetoId}/enlace`,
      headers: { cookie, ...confirmar },
    });
    expect(conEnlace.statusCode).toBe(403);
    expect(await foto()).toEqual(antes);
  });

  it("si ya tiene fila en el legacy y cuenta, responde 409 y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    const res = await alta(cookie, { correo: LUCIA.toUpperCase(), nombre: nombreNuevo() });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("ya está registrada");
    expect(await foto()).toEqual(antes);
  });

  it.each([
    ["dada de baja", { fechabaja: new Date("2020-01-01T00:00:00Z") }],
    ["bloqueada", { fechabloqueo: new Date("2020-01-01T00:00:00Z") }],
    ["sin activar", { activado: 0 }],
  ])("si su fila del legacy está %s, responde 409 y no crea nada", async (_caso, columnas) => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    await insertarLegacy(correo, columnas);
    const antes = await foto();
    const res = await alta(cookie, { correo, nombre: nombreNuevo() });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("no está activa");
    expect(await foto()).toEqual(antes);
  });

  it("si el legacy tiene su correo repetido por mayúsculas, responde 409 y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    await insertarLegacy(correo);
    await insertarLegacy(correo.toUpperCase());
    const antes = await foto();
    const res = await alta(cookie, { correo, nombre: nombreNuevo() });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("mayúsculas");
    expect(await foto()).toEqual(antes);
  });

  it("dos peticiones simultáneas con el mismo correo: una gana, la otra recibe 409 y queda una sola fila", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    const antes = await foto();
    const respuestas = await Promise.all([
      alta(cookie, { correo, nombre: nombreNuevo(), ...obligatorios() }),
      alta(cookie, { correo, nombre: nombreNuevo(), ...obligatorios() }),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await filasLegacy(correo)).toHaveLength(1);
    const despues = await foto();
    expect(despues.usuarios.filter((u) => u.email === correo)).toHaveLength(1);
    expect(despues.auditoria).toHaveLength(antes.auditoria.length + 1);
  });

  it("es una sola transacción: si falla la auditoría no queda ni la fila ni la cuenta", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    await conBd(async (db) => {
      await sql`CREATE FUNCTION lanzadera.fallo_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(
        db,
      );
      await sql`CREATE TRIGGER fallo_de_prueba BEFORE INSERT ON lanzadera.auditoria_administracion FOR EACH ROW EXECUTE FUNCTION lanzadera.fallo_de_prueba()`.execute(
        db,
      );
    });
    try {
      const res = await alta(cookie, {
        correo: correoNuevo(),
        nombre: nombreNuevo(),
        ...obligatorios(),
      });
      expect(res.statusCode).toBe(500);
      expect(await foto()).toEqual(antes);
    } finally {
      await conBd(async (db) => {
        await sql`DROP TRIGGER fallo_de_prueba ON lanzadera.auditoria_administracion`.execute(db);
        await sql`DROP FUNCTION lanzadera.fallo_de_prueba()`.execute(db);
      });
    }
  });
});

describe("S1 · nombres con caracteres que no se ven", () => {
  it.each([
    ["de control", "Ana\u0000Prueba"],
    ["que invierten el texto", "Ana\u202Eziur"],
    ["de ancho cero", "Ana\u200BPrueba"],
  ])("rechaza los caracteres %s y no cambia nada", async (_caso, nombre) => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    expect((await alta(cookie, { correo: correoNuevo(), nombre })).statusCode).toBe(400);
    expect(await foto()).toEqual(antes);
  });

  it("admite acentos, guiones y apóstrofos", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const res = await alta(cookie, {
      correo: correoNuevo(),
      nombre: "Íñigo Prueba O'Ñandú-Zeta",
      ...obligatorios(),
    });
    expect(res.statusCode).toBe(201);
  });
});

describe("S8 · la lista de personas dice quién está activa", () => {
  it("GET /api/personas marca como activas solo a las personas activas en el legacy", async () => {
    const { cookie, correo } = await registrar();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = ${ahora} WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
    const res = await app.inject({ url: "/api/personas", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const por = Object.fromEntries(
      (res.json().personas as { email: string; activa: boolean }[]).map((p) => [p.email, p.activa]),
    );
    expect(por[correo]).toBe(true);
    expect(por[MARTA]).toBe(true);
    expect(por[LUCIA]).toBe(false);
  });
});

describe("S2 · enlace de un solo uso", () => {
  it("devuelve el enlace una vez y guarda solo su SHA-256, válido 24 horas", async () => {
    const { cookie, id } = await registrar();
    const antes = await foto();
    const res = await enlace(cookie, id);
    expect(res.statusCode).toBe(201);
    const { token, expiraEn } = res.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(expiraEn).getTime()).toBe(ahora.getTime() + 24 * HORA);

    const despues = await foto();
    // Restablecer es solo crear el enlace: ni la contraseña ni su fecha cambian hasta que se usa.
    expect(despues.usuarios).toEqual(antes.usuarios);
    const nuevos = despues.enlaces.slice(antes.enlaces.length);
    expect(nuevos).toHaveLength(1);
    expect(nuevos[0]).toMatchObject({
      usuario_id: id,
      token_hash: sha(token),
      creado_en: ahora,
      expira_en: new Date(ahora.getTime() + 24 * HORA),
      usado_en: null,
      cancelado_en: null,
    });
    expect(JSON.stringify(despues)).not.toContain(token);
    const filas = despues.auditoria.slice(antes.auditoria.length);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      actor_id: await idDe(MARTA),
      accion: "enlace_creado",
      sujeto_id: id,
    });
    expect(JSON.stringify(filas)).not.toContain(token);
    expect(JSON.stringify(filas)).not.toContain(sha(token));
  });

  it("los enlaces de personas administradoras se crean con enlace-admin", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    const res = await enlace(cookie, await idDe(IVAN));
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toContain("otra persona administradora");
    expect(await foto()).toEqual(antes);
    const propio = await enlace(cookie, await idDe(MARTA));
    expect(propio.statusCode).toBe(403);
    expect(propio.json().error).toContain("enlace-admin");
    expect(await foto()).toEqual(antes);
  });

  it.each(["same-site", "cross-site", "none"])(
    "rechaza una petición que el navegador declara «%s», aunque lleve la sesión",
    async (origen) => {
      const { cookie, id } = await registrar();
      const antes = await foto();
      const pedir = (sitio: string) =>
        app.inject({
          method: "POST",
          url: `/api/admin/personas/${id}/enlace`,
          headers: { cookie, "sec-fetch-site": sitio },
        });
      expect((await pedir(origen)).statusCode).toBe(403);
      expect(await foto()).toEqual(antes);
      expect((await pedir("same-origin")).statusCode).toBe(201);
    },
  );

  it("uno nuevo cancela los anteriores sin usar y deja intactos los usados", async () => {
    const { cookie, id } = await registrar();
    const usado = await crearEnlace(cookie, id);
    expect((await acceso({ token: usado.token, password: contrasenaNueva() })).statusCode).toBe(
      204,
    );
    const primero = await crearEnlace(cookie, id);
    ahora = new Date(ahora.getTime() + 1000);
    const segundo = await crearEnlace(cookie, id);

    const filas = (await foto()).enlaces.filter((e) => e.usuario_id === id);
    expect(filas.find((e) => e.token_hash === sha(usado.token))?.cancelado_en).toBeNull();
    expect(filas.find((e) => e.token_hash === sha(primero.token))?.cancelado_en).toEqual(
      new Date(ahora.getTime()),
    );
    expect(filas.find((e) => e.token_hash === sha(segundo.token))?.cancelado_en).toBeNull();

    expect((await acceso({ token: primero.token, password: contrasenaNueva() })).json()).toEqual(
      GENERICO,
    );
    expect((await acceso({ token: segundo.token, password: contrasenaNueva() })).statusCode).toBe(
      204,
    );
  });

  it("el enlace de otra persona no se cancela", async () => {
    const a = await registrar();
    const b = await registrar();
    const deA = await crearEnlace(a.cookie, a.id);
    await crearEnlace(b.cookie, b.id);
    expect((await acceso({ token: deA.token, password: contrasenaNueva() })).statusCode).toBe(204);
  });

  it.each([
    ["una persona sin sesión", "sin-sesion", 401],
    ["una persona que no es administradora", "no-admin", 403],
  ])("%s recibe %i y no cambia nada", async (_caso, quien, estado) => {
    const { id } = await registrar();
    const cookie = quien === "no-admin" ? (await sesionDe(app, JORGE)).cookie : undefined;
    const antes = await foto();
    expect((await enlace(cookie, id)).statusCode).toBe(estado);
    expect(await foto()).toEqual(antes);
  });

  it("para una persona que no existe responde 404, con un id no válido 400, y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    expect((await enlace(cookie, 999_999)).statusCode).toBe(404);
    expect((await enlace(cookie, "abc")).statusCode).toBe(400);
    expect(await foto()).toEqual(antes);
  });

  it("para una persona que ya no está activa responde 409 y no cambia nada", async () => {
    const { cookie, id, correo } = await registrar();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0 WHERE correousuario = ${correo}`.execute(
        db,
      ),
    );
    const antes = await foto();
    const res = await enlace(cookie, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("no está activa");
    expect(await foto()).toEqual(antes);
  });

  it("es una sola transacción: si falla la auditoría no se crea ni se cancela nada", async () => {
    const { cookie, id } = await registrar();
    await crearEnlace(cookie, id);
    const antes = await foto();
    await conBd(async (db) => {
      await sql`CREATE FUNCTION lanzadera.fallo_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(
        db,
      );
      await sql`CREATE TRIGGER fallo_de_prueba BEFORE INSERT ON lanzadera.auditoria_administracion FOR EACH ROW EXECUTE FUNCTION lanzadera.fallo_de_prueba()`.execute(
        db,
      );
    });
    try {
      expect((await enlace(cookie, id)).statusCode).toBe(500);
      expect(await foto()).toEqual(antes);
    } finally {
      await conBd(async (db) => {
        await sql`DROP TRIGGER fallo_de_prueba ON lanzadera.auditoria_administracion`.execute(db);
        await sql`DROP FUNCTION lanzadera.fallo_de_prueba()`.execute(db);
      });
    }
  });
});

describe("S3 · usar el enlace", () => {
  it("fija la contraseña, desbloquea, consume el enlace y cierra las sesiones de la persona", async () => {
    const { cookie: admin } = await sesionDe(app, MARTA);
    const lucia = await idDe(LUCIA);
    const sesionLucia = await sesionDe(app, LUCIA);
    const sesionJorge = await sesionDe(app, JORGE);
    const { token } = await crearEnlace(admin, lucia);
    await conBd((db) =>
      db
        .updateTable("usuarios")
        .set({ fallos_login: 3, bloqueado_hasta: new Date(ahora.getTime() + 600_000) })
        .where("id", "=", lucia)
        .execute(),
    );
    const antes = await foto();
    const password = contrasenaNueva();

    const res = await acceso({ token, password });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");

    const despues = await foto();
    const cuenta = despues.usuarios.find((u) => u.id === lucia);
    expect(cuenta).toMatchObject({
      fallos_login: 0,
      bloqueado_hasta: null,
      contrasena_desde: ahora,
    });
    expect(despues.legacy).toEqual(antes.legacy);
    expect(cuenta?.password_hash).not.toBe(
      antes.usuarios.find((u) => u.id === lucia)?.password_hash,
    );
    expect(despues.usuarios.filter((u) => u.id !== lucia)).toEqual(
      antes.usuarios.filter((u) => u.id !== lucia),
    );
    expect(despues.enlaces.find((e) => e.token_hash === sha(token))?.usado_en).toEqual(ahora);
    expect(despues.sesiones.some((s) => s.usuario_id === lucia)).toBe(false);
    expect(despues.sesiones.some((s) => s.usuario_id !== lucia)).toBe(true);
    expect((await app.inject({ url: "/api/me", headers: sesionLucia })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/me", headers: sesionJorge })).statusCode).toBe(200);
    expect((await login(app, LUCIA, password)).statusCode).toBe(204);

    const filas = despues.auditoria.slice(antes.auditoria.length);
    expect(filas).toHaveLength(1);
    // Quien lo usa no se ha identificado: consta quién lo creó.
    expect(filas[0]).toMatchObject({
      actor_id: null,
      accion: "enlace_usado",
      sujeto_id: lucia,
      detalle: { creadoPor: await idDe(MARTA) },
    });
    const avisos = await conBd((db) =>
      db.selectFrom("avisos_usuario").selectAll().where("usuario_id", "=", lucia).execute(),
    );
    expect(avisos.at(-1)).toMatchObject({ leido: false, momento: ahora });
    expect(avisos.at(-1)?.texto).toContain(
      "Se ha fijado su contraseña de la Lanzadera web con un enlace de acceso",
    );
    const texto = JSON.stringify(filas);
    for (const secreto of [LUCIA, token, sha(token), password, cuenta?.password_hash ?? "?"]) {
      expect(texto).not.toContain(secreto);
    }
  });

  it("rechaza una contraseña fácil o que contiene su correo, y el enlace sigue sirviendo", async () => {
    const { cookie, id, correo } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    const antes = await foto();
    for (const password of ["Contraseña2026!", `${correo.split("@")[0]}-T7#mWq9!zRb4`]) {
      const res = await acceso({ token, password });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toContain("demasiado fácil de adivinar");
    }
    expect(await foto()).toEqual(antes);
    expect((await acceso({ token, password: contrasenaNueva() })).statusCode).toBe(204);
  });

  it("al fijar la contraseña se entra ya, aunque la dirección estuviera bloqueada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const { token } = await crearEnlace(cookie, await idDe(LUCIA));
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "incorrecta");
    expect((await login(app, LUCIA)).statusCode).toBe(401);
    const password = contrasenaNueva();
    expect((await acceso({ token, password })).statusCode).toBe(204);
    expect((await login(app, LUCIA, password)).statusCode).toBe(204);
  });

  it("una persona recién registrada entra con la contraseña que elige", async () => {
    const { cookie, id, correo } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    const password = contrasenaNueva();
    expect((await acceso({ token, password })).statusCode).toBe(204);
    const entrada = await login(app, correo, password);
    expect(entrada.statusCode).toBe(204);
  });

  it("el enlace vale hasta justo antes de las 24 horas", async () => {
    const { cookie, id } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    ahora = new Date(ahora.getTime() + 24 * HORA - 1000);
    expect((await acceso({ token, password: contrasenaNueva() })).statusCode).toBe(204);
  });

  it.each([
    ["muy corta", "x".repeat(11)],
    ["demasiado larga", "x".repeat(201)],
    ["de solo espacios", " ".repeat(12)],
    ["que no es texto", 123456789012],
  ])("una contraseña %s da 400 con su mensaje y no consume el enlace", async (_caso, password) => {
    const { cookie, id } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    const antes = await foto();
    const res = await acceso({ token, password });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/12.*200/);
    expect(res.json()).not.toEqual(GENERICO);
    expect(await foto()).toEqual(antes);
    expect((await acceso({ token, password: contrasenaNueva() })).statusCode).toBe(204);
  });

  it("admite contraseñas de 12 y de 200 caracteres", async () => {
    const a = await registrar();
    const b = await registrar();
    const ta = await crearEnlace(a.cookie, a.id);
    const tb = await crearEnlace(b.cookie, b.id);
    expect((await acceso({ token: ta.token, password: "T7#mWq9!zRb4" })).statusCode).toBe(204);
    expect(
      (await acceso({ token: tb.token, password: contrasenaNueva().repeat(10).slice(0, 200) }))
        .statusCode,
    ).toBe(204);
  });

  it("un enlace desconocido, caducado, cancelado o usado, o una persona ya no activa dan el mismo 400", async () => {
    const { cookie: sesionInicial, id, correo } = await registrar();
    let cookie = sesionInicial;
    const password = contrasenaNueva();
    const respuestas: [string, { statusCode: number; json: () => unknown }][] = [];

    respuestas.push(["desconocido", await acceso({ token: "no-existe", password })]);
    respuestas.push(["sin token", await acceso({ password })]);

    const caducado = await crearEnlace(cookie, id);
    const sinUsar = (await foto()).usuarios;
    ahora = new Date(ahora.getTime() + 24 * HORA);
    // La sesión de la persona administradora dura 8 horas: se vuelve a entrar con el reloj nuevo.
    cookie = (await sesionDe(app, MARTA)).cookie;
    respuestas.push(["caducado", await acceso({ token: caducado.token, password })]);

    const cancelado = await crearEnlace(cookie, id);
    await crearEnlace(cookie, id);
    respuestas.push(["cancelado", await acceso({ token: cancelado.token, password })]);
    expect((await foto()).usuarios).toEqual(sinUsar);

    const usado = await crearEnlace(cookie, id);
    expect((await acceso({ token: usado.token, password })).statusCode).toBe(204);
    const fijadaEn = ahora;
    ahora = new Date(ahora.getTime() + 60_000);
    respuestas.push(["usado", await acceso({ token: usado.token, password })]);
    expect((await foto()).usuarios.find((u) => u.id === id)?.contrasena_desde).toEqual(fijadaEn);

    const vigente = await crearEnlace(cookie, id);
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0 WHERE correousuario = ${correo}`.execute(
        db,
      ),
    );
    const antes = await foto();
    respuestas.push(["persona inactiva", await acceso({ token: vigente.token, password })]);
    expect(await foto()).toEqual(antes);

    for (const [caso, r] of respuestas) {
      expect(r.statusCode, caso).toBe(400);
      expect(r.json(), caso).toEqual(GENERICO);
    }
    expect(
      (await foto()).enlaces.find((e) => e.token_hash === sha(vigente.token))?.usado_en,
    ).toBeNull();
  });

  it("dos usos simultáneos: solo uno lo consigue", async () => {
    const { cookie, id, correo } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    const a = contrasenaNueva();
    const b = contrasenaNueva();
    const respuestas = await Promise.all([
      acceso({ token, password: a }),
      acceso({ token, password: b }),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([204, 400]);
    const gana = respuestas[0]?.statusCode === 204 ? a : b;
    const pierde = gana === a ? b : a;
    expect((await login(app, correo, pierde)).statusCode).toBe(401);
    expect((await login(app, correo, gana)).statusCode).toBe(204);
    const filas = (await auditoria()).filter(
      (f) => f.accion === "enlace_usado" && f.sujeto_id === id,
    );
    expect(filas).toHaveLength(1);
  });

  it("los intentos fallidos cuentan en el límite por IP del login", async () => {
    const { cookie, id } = await registrar();
    const { token } = await crearEnlace(cookie, id);
    const password = contrasenaNueva();
    for (let i = 0; i < MAX_INTENTOS_IP; i++) {
      expect((await acceso({ token: `falso-${i}`, password })).statusCode).toBe(400);
    }
    const antes = await foto();
    const bloqueado = await acceso({ token, password });
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.headers["retry-after"]).toBeDefined();
    expect(await foto()).toEqual(antes);
    // El mismo límite vale para el login.
    expect((await login(app, LUCIA)).statusCode).toBe(429);
    // Otra IP no está bloqueada y el enlace sigue sin consumir.
    expect((await acceso({ token, password }, "10.9.8.7")).statusCode).toBe(204);
  });
});

describe("S4 · auditoría de la administración", () => {
  it("solo admite inserciones y no guarda datos personales en sus columnas", async () => {
    await registrar();
    const antes = await auditoria();
    expect(antes.length).toBeGreaterThan(0);
    const columnas = await conBd(
      async (db) =>
        (
          await sql<{ column_name: string }>`SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lanzadera' AND table_name = 'auditoria_administracion'`.execute(
            db,
          )
        ).rows,
    );
    expect(columnas.map((c) => c.column_name).sort()).toEqual(
      ["accion", "actor_id", "detalle", "id", "momento", "sujeto_id"].sort(),
    );
    for (const orden of [
      "UPDATE lanzadera.auditoria_administracion SET accion = 'otra'",
      "DELETE FROM lanzadera.auditoria_administracion",
      "TRUNCATE lanzadera.auditoria_administracion",
    ]) {
      await expect(conBd((db) => sql.raw(orden).execute(db))).rejects.toThrow(
        /solo admite inserciones/,
      );
    }
    expect(await auditoria()).toEqual(antes);
  });
});
