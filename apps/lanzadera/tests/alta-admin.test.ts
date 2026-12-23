import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { CREDENCIALES, contrasenaDe, crearApp, DESCONOCIDA, LUCIA, login } from "./helpers.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };
const DATOS = {
  LANZADERA_ADMIN_EMAIL: DESCONOCIDA.toUpperCase(),
  LANZADERA_ADMIN_NOMBRE: "Persona Administradora",
  LANZADERA_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-alta`,
};

function alta(variables: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/server/alta-admin.ts"], {
    env: { ...process.env, ...DATOS, ...variables },
    encoding: "utf8",
  });
}

async function estado() {
  const db = createDb(loadDatabaseUrl());
  try {
    return {
      usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
      accesos: await db
        .selectFrom("accesos")
        .selectAll()
        .orderBy("usuario_id")
        .orderBy("aplicacion_id")
        .execute(),
    };
  } finally {
    await db.destroy();
  }
}

async function yo(app: FastifyInstance, email: string, password: string) {
  const entrada = await login(app, email, password);
  expect(entrada.statusCode).toBe(204);
  const c = entrada.cookies[0];
  const me = await app.inject({ url: "/api/me", headers: { cookie: `${c?.name}=${c?.value}` } });
  return me.json();
}

let app: FastifyInstance;
afterEach(() => app.close());

describe("alta de la persona administradora", () => {
  it(
    "entra como administradora de todas las aplicaciones y no toca a nadie más",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      const r = alta();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain(DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(r.stdout.toLowerCase()).not.toContain(DESCONOCIDA);

      const me = await yo(app, DESCONOCIDA, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.esAdmin).toBe(true);
      expect(me.usuario.nombre).toBe(DATOS.LANZADERA_ADMIN_NOMBRE);
      expect(me.otrasAplicaciones).toEqual([]);
      expect(me.aplicaciones.length).toBeGreaterThan(0);

      const despues = await estado();
      expect(despues.usuarios.slice(0, -1)).toEqual(antes.usuarios);
      const nueva = despues.usuarios.at(-1);
      expect(despues.accesos.filter((a) => a.usuario_id !== nueva?.id)).toEqual(antes.accesos);
    },
  );

  it(
    "sobre una persona que ya existe, la hace administradora y cambia su contraseña",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      expect(alta({ LANZADERA_ADMIN_EMAIL: LUCIA }).status).toBe(0);
      const me = await yo(app, LUCIA, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.esAdmin).toBe(true);
      expect(me.otrasAplicaciones).toEqual([]);
      expect((await login(app, LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
      expect((await estado()).usuarios).toHaveLength(antes.usuarios.length);
    },
  );

  it.each([
    ["sin correo", { LANZADERA_ADMIN_EMAIL: undefined }, "LANZADERA_ADMIN_EMAIL"],
    ["con un correo no válido", { LANZADERA_ADMIN_EMAIL: "sin-arroba" }, "LANZADERA_ADMIN_EMAIL"],
    ["sin nombre", { LANZADERA_ADMIN_NOMBRE: "  " }, "LANZADERA_ADMIN_NOMBRE"],
    ["sin contraseña", { LANZADERA_ADMIN_PASSWORD: undefined }, "LANZADERA_ADMIN_PASSWORD"],
    ["con 11 caracteres", { LANZADERA_ADMIN_PASSWORD: "x".repeat(11) }, "LANZADERA_ADMIN_PASSWORD"],
    ["con más de 200", { LANZADERA_ADMIN_PASSWORD: "x".repeat(201) }, "LANZADERA_ADMIN_PASSWORD"],
  ] as [string, Record<string, string | undefined>, string][])(
    "se niega %s y no toca la BD",
    LIMITE,
    async (_caso, cambio, variable) => {
      app = await crearApp();
      const antes = await estado();
      const r = alta(cambio);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(variable);
      expect(r.stdout).toBe("");
      expect(await estado()).toEqual(antes);
    },
  );

  it("una persona dada de alta sin permisos entra en la Lanzadera", async () => {
    app = await crearApp();
    const db = createDb(loadDatabaseUrl());
    try {
      const { id } = await db
        .selectFrom("usuarios")
        .select("id")
        .where("email", "=", LUCIA)
        .executeTakeFirstOrThrow();
      await db.deleteFrom("accesos").where("usuario_id", "=", id).execute();
    } finally {
      await db.destroy();
    }
    const me = await yo(app, LUCIA, contrasenaDe(LUCIA));
    expect(me.aplicaciones).toEqual([]);
    expect(me.otrasAplicaciones.length).toBeGreaterThan(0);
  });
});
