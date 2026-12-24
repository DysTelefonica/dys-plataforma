import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { CREDENCIALES, conBd, correoNuevo, crearApp, LUCIA } from "./helpers.js";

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

let app: FastifyInstance;
afterEach(() => app.close());

describe("S6 · la siembra sintética no toca una base con personas reales", () => {
  it("se niega y no cambia nada si hay una cuenta que no es una de las suyas", LIMITE, async () => {
    app = await crearApp();
    await conBd((db) =>
      db
        .insertInto("usuarios")
        .values({ email: correoNuevo(), nombre: "Persona real", cargo: "", password_hash: "x" })
        .execute(),
    );
    const antes = await estado();
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
      env: { ...process.env, ...SIEMBRA },
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("seed: rechazado");
    expect(r.stderr).toContain("no son suyas");
    expect(r.stderr).not.toContain(SIEMBRA.SEED_PASSWORD);
    expect(await estado()).toEqual(antes);
  });

  it(
    "con otra base de correo, también ve como ajenas las cuentas ya sembradas",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      const r = spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
        env: { ...process.env, ...SIEMBRA, SEED_CORREO_BASE: correoNuevo() },
        encoding: "utf8",
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("no son suyas");
      expect(await estado()).toEqual(antes);
      expect((await estado()).usuarios.some((u) => u.email === LUCIA)).toBe(true);
    },
  );
});
