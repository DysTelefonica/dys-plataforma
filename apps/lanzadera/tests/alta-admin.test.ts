import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import {
  CREDENCIALES,
  conBd,
  contrasenaDe,
  crearApp,
  DESCONOCIDA,
  IVAN,
  LUCIA,
  login,
  ponerPersona,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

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

/** Lo que hay en la web y en la réplica del legacy: tras un rechazo, o para otras personas, no cambia. */
async function estado() {
  return conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    personas: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(db)
    ).rows,
    permisos: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY correousuario, idaplicacion`.execute(
        db,
      )
    ).rows,
    catalogo: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`.execute(db)
    ).rows,
  }));
}

const de = (correo: string) => (f: Record<string, unknown>) => f.correousuario === correo;

async function yo(app: FastifyInstance, email: string, password: string) {
  const entrada = await login(app, email, password);
  expect(entrada.statusCode).toBe(204);
  const c = entrada.cookies[0];
  const me = await app.inject({ url: "/api/me", headers: { cookie: `${c?.name}=${c?.value}` } });
  return me.json();
}

/** El alta solo funciona sin ninguna persona administradora general activa: la siembra deja dos. */
const sinAdministradores = () =>
  conBd((db) =>
    sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET esadministrador = 'No'
      WHERE esadministrador = 'Sí'`.execute(db),
  );

let app: FastifyInstance;
afterEach(() => app.close());

describe("alta de la persona administradora", () => {
  it(
    "entra como administradora de todas las aplicaciones y no toca a nadie más",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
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
      expect(me.aplicaciones).toHaveLength(APLICACIONES_LEGACY.length);
      for (const a of me.aplicaciones) expect(a.permisos.EsUsuarioAdministrador).toBe(true);

      const despues = await estado();
      expect(despues.usuarios.slice(0, -1)).toEqual(antes.usuarios);
      // En el legacy: una fila de persona y una de permisos por aplicación del fichero, y nada más cambia.
      expect(despues.personas.filter((f) => f.correousuario !== DESCONOCIDA)).toEqual(
        antes.personas,
      );
      expect(despues.permisos.filter((f) => f.correousuario !== DESCONOCIDA)).toEqual(
        antes.permisos,
      );
      const fila = despues.personas.find(de(DESCONOCIDA));
      expect(fila).toMatchObject({
        nombre: DATOS.LANZADERA_ADMIN_NOMBRE,
        esadministrador: "Sí",
        activado: -1,
        fechabaja: null,
        fechabloqueo: null,
        password: null,
        passincialplana: null,
      });
      const suyos = despues.permisos.filter(de(DESCONOCIDA));
      expect(suyos.map((f) => f.idaplicacion).sort()).toEqual(
        APLICACIONES_LEGACY.map((a) => a.idaplicacion).sort(),
      );
      for (const f of suyos) {
        expect(f).toMatchObject({ esusuarioadministrador: "Sí", esusuariosinacceso: "No" });
      }
    },
  );

  it(
    "sobre una persona que ya existe, la hace administradora y cambia su contraseña",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
      const antes = await estado();
      expect(alta({ LANZADERA_ADMIN_EMAIL: LUCIA }).status).toBe(0);
      const me = await yo(app, LUCIA, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.esAdmin).toBe(true);
      expect(me.otrasAplicaciones).toEqual([]);
      expect((await login(app, LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
      const despues = await estado();
      expect(despues.usuarios).toHaveLength(antes.usuarios.length);
      expect(despues.personas.filter((f) => f.correousuario !== LUCIA)).toEqual(
        antes.personas.filter((f) => f.correousuario !== LUCIA),
      );
      expect(despues.permisos.filter((f) => f.correousuario !== LUCIA)).toEqual(
        antes.permisos.filter((f) => f.correousuario !== LUCIA),
      );
    },
  );

  it(
    "una persona dada de baja o sin acceso queda activa y administradora de todo",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
      await ponerPersona(LUCIA, {
        activado: 0,
        fechabaja: new Date("2026-01-01T00:00:00Z"),
        fechabloqueo: new Date("2026-01-02T00:00:00Z"),
      });
      await conBd((db) =>
        sql`UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos SET esusuariosinacceso = 'Sí' WHERE correousuario = ${LUCIA}`.execute(
          db,
        ),
      );
      expect(alta({ LANZADERA_ADMIN_EMAIL: LUCIA }).status).toBe(0);
      const despues = await estado();
      expect(despues.personas.find(de(LUCIA))).toMatchObject({
        activado: -1,
        fechabaja: null,
        fechabloqueo: null,
        esadministrador: "Sí",
      });
      const me = await yo(app, LUCIA, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.aplicaciones).toHaveLength(APLICACIONES_LEGACY.length);
    },
  );

  it(
    "se niega si ya hay una persona administradora general activa y no cambia nada",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      const r = alta();
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("alta-admin: rechazado");
      expect(r.stderr).toContain("administradora general activa");
      expect(r.stderr).not.toContain(DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(await estado()).toEqual(antes);
    },
  );

  it("queda en la auditoría y cierra las sesiones de quien ya tenía cuenta", LIMITE, async () => {
    app = await crearApp();
    await sinAdministradores();
    const headers = await sesionDe(app, LUCIA);
    expect((await app.inject({ url: "/api/me", headers })).statusCode).toBe(200);
    expect(alta({ LANZADERA_ADMIN_EMAIL: LUCIA }).status).toBe(0);
    expect((await app.inject({ url: "/api/me", headers })).statusCode).toBe(401);
    const ultima = await conBd((db) =>
      db
        .selectFrom("auditoria_administracion as a")
        .innerJoin("usuarios as u", "u.id", "a.sujeto_id")
        .select(["a.accion", "a.actor_id", "a.detalle", "u.email"])
        .orderBy("a.id", "desc")
        .limit(1)
        .executeTakeFirst(),
    );
    expect(ultima).toEqual({
      accion: "administrador_registrado",
      actor_id: null,
      detalle: {},
      email: LUCIA,
    });
  });

  it("funciona si las administradoras que hay no están activas", LIMITE, async () => {
    app = await crearApp();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0
        WHERE esadministrador = 'Sí' AND correousuario <> ${IVAN}`.execute(db),
    );
    await ponerPersona(IVAN, { fechabaja: new Date("2026-01-01T00:00:00Z") });
    expect(alta().status).toBe(0);
  });

  it.each([
    ["sin correo", { LANZADERA_ADMIN_EMAIL: undefined }, "LANZADERA_ADMIN_EMAIL"],
    ["con un correo no válido", { LANZADERA_ADMIN_EMAIL: "sin-arroba" }, "LANZADERA_ADMIN_EMAIL"],
    ["sin nombre", { LANZADERA_ADMIN_NOMBRE: "  " }, "LANZADERA_ADMIN_NOMBRE"],
    ["sin contraseña", { LANZADERA_ADMIN_PASSWORD: undefined }, "LANZADERA_ADMIN_PASSWORD"],
    ["con 11 caracteres", { LANZADERA_ADMIN_PASSWORD: "x".repeat(11) }, "LANZADERA_ADMIN_PASSWORD"],
    ["demasiado fácil", { LANZADERA_ADMIN_PASSWORD: "Contraseña2026!" }, "fácil de adivinar"],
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
    await quitarPermisos(LUCIA);
    const me = await yo(app, LUCIA, contrasenaDe(LUCIA));
    expect(me.aplicaciones).toEqual([]);
    expect(me.otrasAplicaciones.length).toBeGreaterThan(0);
  });
});
