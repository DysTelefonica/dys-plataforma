import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import {
  CREDENCIALES,
  conBd,
  correoNuevo,
  crearApp,
  LUCIA,
  sesionDe,
  vaciarLegacy,
  vaciarUsuarios,
} from "./helpers.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };
const SIEMBRA = {
  ALLOW_DEV_SEED: "1",
  SEED_CORREO_BASE: CREDENCIALES.correoBase,
  SEED_PASSWORD: `${CREDENCIALES.personas}-otra`,
  SEED_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-otra`,
};

const estado = () =>
  conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    sesiones: await db.selectFrom("sesiones").selectAll().orderBy("id").execute(),
    aplicaciones: await db.selectFrom("aplicaciones").selectAll().orderBy("id").execute(),
    legacy: (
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
  }));

const sembrar = (variables: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
    env: { ...process.env, ...SIEMBRA, ...variables },
    encoding: "utf8",
  });

/** Lo que debe decir un rechazo: el motivo, sin contraseñas y sin salida normal. */
function esperarRechazo(r: ReturnType<typeof sembrar>, motivo = "ya tiene usuarios") {
  expect(r.status).toBe(1);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("seed: rechazado");
  expect(r.stderr).toContain(motivo);
  expect(r.stderr).not.toContain(SIEMBRA.SEED_PASSWORD);
  expect(r.stderr).not.toContain(SIEMBRA.SEED_ADMIN_PASSWORD);
}

let app: FastifyInstance;
afterEach(() => app.close());

describe("la siembra sintética solo vale para una base sin usuarios", () => {
  it("se niega y no cambia nada si hay una cuenta que no es una de las suyas", LIMITE, async () => {
    app = await crearApp();
    await conBd((db) =>
      db
        .insertInto("usuarios")
        .values({ email: correoNuevo(), nombre: "Persona real", cargo: "", password_hash: "x" })
        .execute(),
    );
    const antes = await estado();
    esperarRechazo(sembrar());
    expect(await estado()).toEqual(antes);
  });

  it(
    "con otra base de correo, también se niega ante las cuentas ya sembradas",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      esperarRechazo(sembrar({ SEED_CORREO_BASE: correoNuevo() }));
      expect(await estado()).toEqual(antes);
      expect((await estado()).usuarios.some((u) => u.email === LUCIA)).toBe(true);
    },
  );

  it(
    "se niega ante sus propias cuentas y no pisa lo que una persona haya cambiado",
    LIMITE,
    async () => {
      app = await crearApp();
      await sesionDe(app, LUCIA);
      // Una persona de muestra cambia su contraseña, su nombre y un permiso.
      await conBd(async (db) => {
        await db
          .updateTable("usuarios")
          .set({ password_hash: "hash-cambiado-por-la-persona", nombre: "Nombre cambiado" })
          .where("email", "=", LUCIA)
          .execute();
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos
          SET esusuariotecnico = 'No', esusuariocalidad = 'Sí' WHERE correousuario = ${LUCIA}`.execute(
          db,
        );
      });
      const antes = await estado();
      expect(antes.sesiones.length).toBeGreaterThan(0);
      esperarRechazo(sembrar());
      expect(await estado()).toEqual(antes);
    },
  );

  it(
    "sin cuentas, pero con personas o permisos copiados de Access, se niega y no cambia nada",
    LIMITE,
    async () => {
      app = await crearApp();
      // Lo que quedaría al copiar los datos de Access en una base nueva: réplica con filas y web sin cuentas.
      await vaciarUsuarios();
      const antes = await estado();
      expect(antes.usuarios).toEqual([]);
      expect(antes.legacy.length).toBeGreaterThan(0);
      esperarRechazo(sembrar(), "tiene datos copiados de Access");
      expect(await estado()).toEqual(antes);
    },
  );

  it(
    "con la base vacía de verdad sí siembra, aunque ya esté el catálogo de aplicaciones",
    LIMITE,
    async () => {
      app = await crearApp();
      await vaciarUsuarios();
      await vaciarLegacy();
      const r = sembrar();
      expect(r.status, r.stderr).toBe(0);
      expect((await estado()).usuarios.length).toBeGreaterThan(0);
    },
  );
});
