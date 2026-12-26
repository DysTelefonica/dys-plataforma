import { spawnSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import {
  CREDENCIALES,
  conBd,
  contrasenaDe,
  crearApp,
  IVAN,
  LUCIA,
  login,
  MARTA,
} from "./helpers.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };
const NUEVAS = {
  ALLOW_DEV_SEED: "1",
  SEED_CORREO_BASE: CREDENCIALES.correoBase,
  SEED_PASSWORD: `${CREDENCIALES.personas}-nueva`,
  SEED_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-nueva`,
};

function sembrarCon(variables: Record<string, string | undefined>) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
    env: { ...process.env, ...variables },
    encoding: "utf8",
  });
}

async function usuarios() {
  const db = createDb(loadDatabaseUrl());
  try {
    return await db.selectFrom("usuarios").selectAll().orderBy("id").execute();
  } finally {
    await db.destroy();
  }
}

/** La siembra solo vale para una base sin usuarios: se vacían los de la base de este fichero de pruebas. */
const vaciarUsuarios = () =>
  conBd((db) =>
    db.transaction().execute(async (trx) => {
      // Estas tablas solo admiten inserciones y dependen de los usuarios: se vacían con sus disparadores apartados.
      const soloInserciones = ["entradas_aplicacion", "auditoria_administracion", "accesos_sesion"];
      for (const t of soloInserciones)
        await sql`alter table ${sql.table(`lanzadera.${t}`)} disable trigger user`.execute(trx);
      await sql`truncate lanzadera.usuarios restart identity cascade`.execute(trx);
      for (const t of soloInserciones)
        await sql`alter table ${sql.table(`lanzadera.${t}`)} enable trigger user`.execute(trx);
    }),
  );

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("credenciales de la siembra", () => {
  it("cada grupo entra solo con la suya, y la anterior deja de valer", LIMITE, async () => {
    app = await crearApp();
    await login(app, LUCIA, "incorrecta");
    expect((await usuarios()).some((u) => u.fallos_login > 0)).toBe(true);
    await vaciarUsuarios();
    const r = sembrarCon(NUEVAS);
    expect(r.status).toBe(0);
    expect(await usuarios()).toHaveLength(5);
    expect((await usuarios()).every((u) => u.fallos_login === 0)).toBe(true);
    for (const secreto of [NUEVAS.SEED_PASSWORD, NUEVAS.SEED_ADMIN_PASSWORD]) {
      expect(r.stdout + r.stderr).not.toContain(secreto);
    }
    for (const [correo, propia, ajena] of [
      [LUCIA, NUEVAS.SEED_PASSWORD, NUEVAS.SEED_ADMIN_PASSWORD],
      [MARTA, NUEVAS.SEED_ADMIN_PASSWORD, NUEVAS.SEED_PASSWORD],
      [IVAN, NUEVAS.SEED_ADMIN_PASSWORD, NUEVAS.SEED_PASSWORD],
    ] as const) {
      expect((await login(app, correo, propia)).statusCode).toBe(204);
      expect((await login(app, correo, ajena)).statusCode).toBe(401);
      expect((await login(app, correo, contrasenaDe(correo))).statusCode).toBe(401);
    }
  });

  it.each([
    ["sin ALLOW_DEV_SEED", { ALLOW_DEV_SEED: undefined }, "ALLOW_DEV_SEED=1"],
    ["sin SEED_PASSWORD", { SEED_PASSWORD: undefined }, "Define SEED_PASSWORD"],
    ["sin SEED_ADMIN_PASSWORD", { SEED_ADMIN_PASSWORD: undefined }, "Define SEED_ADMIN_PASSWORD"],
    ["con 11 caracteres", { SEED_PASSWORD: "x".repeat(11) }, "al menos 12 caracteres"],
    ["con solo espacios", { SEED_PASSWORD: " ".repeat(12) }, "al menos 12 caracteres"],
    ["con las dos iguales", { SEED_ADMIN_PASSWORD: NUEVAS.SEED_PASSWORD }, "deben ser distintas"],
    ["sin SEED_CORREO_BASE", { SEED_CORREO_BASE: undefined }, "Define SEED_CORREO_BASE"],
    ["con un correo no válido", { SEED_CORREO_BASE: "sin-arroba" }, "Define SEED_CORREO_BASE"],
  ] as [string, Record<string, string | undefined>, string][])(
    "se niega %s y no toca la BD",
    LIMITE,
    async (_caso, cambio, motivo) => {
      app = await crearApp();
      const antes = await usuarios();
      const r = sembrarCon({ ...NUEVAS, ...cambio });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(motivo);
      expect(r.stdout).toBe("");
      expect(await usuarios()).toEqual(antes);
    },
  );
});
