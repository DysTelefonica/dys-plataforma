import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import {
  CREDENCIALES,
  conBd,
  contrasenaNueva,
  correoNuevo,
  crearApp,
  LUCIA,
  login,
  MARTA,
  ponerPersona,
  urlDelRol,
} from "./helpers.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };

function enlaceAdmin(variables: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/server/enlace-admin.ts"], {
    env: {
      ...process.env,
      DATABASE_URL: urlDelRol(),
      LANZADERA_ADMIN_EMAIL: MARTA.toUpperCase(),
      ...variables,
    },
    encoding: "utf8",
  });
}

const foto = () =>
  conBd(async (db) => ({
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    legacy: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(db)
    ).rows,
  }));

let app: FastifyInstance;
afterEach(() => app.close());

describe("S5 · enlace-admin", () => {
  it(
    "imprime solo la ruta con el token y su caducidad, y el enlace sirve para entrar",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await foto();
      const r = enlaceAdmin();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const lineas = r.stdout.trim().split(/\r?\n/);
      expect(lineas).toHaveLength(2);
      const token = lineas[0]?.match(/^\/acceso#([A-Za-z0-9_-]{43})$/)?.[1] ?? "";
      expect(token).not.toBe("");
      expect(lineas[1]).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      const caduca = new Date(lineas[1]?.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0] ?? "");
      expect(Math.abs(caduca.getTime() - (Date.now() + 24 * 3600_000))).toBeLessThan(5 * 60_000);
      for (const secreto of [CREDENCIALES.administradores, MARTA]) {
        expect(r.stdout.toLowerCase()).not.toContain(secreto);
      }

      const despues = await foto();
      const nuevo = despues.enlaces.slice(antes.enlaces.length);
      expect(nuevo).toHaveLength(1);
      expect(nuevo[0]?.token_hash).toBe(createHash("sha256").update(token).digest("hex"));
      const marta = despues.usuarios.find((u) => u.email === MARTA)?.id;
      expect(nuevo[0]?.usuario_id).toBe(marta);
      const filas = despues.auditoria.slice(antes.auditoria.length);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ actor_id: null, accion: "enlace_creado", sujeto_id: marta });
      expect(JSON.stringify(filas)).not.toContain(token);
      expect(despues.usuarios).toEqual(antes.usuarios);
      expect(despues.legacy).toEqual(antes.legacy);

      const password = contrasenaNueva();
      const uso = await app.inject({
        method: "POST",
        url: "/api/acceso",
        payload: { token, password },
      });
      expect(uso.statusCode).toBe(204);
      expect((await login(app, MARTA, password)).statusCode).toBe(204);
    },
  );

  it.each([
    ["sin correo", { LANZADERA_ADMIN_EMAIL: "" }],
    ["con un correo que no existe", { LANZADERA_ADMIN_EMAIL: correoNuevo() }],
    ["con una persona que no es administradora", { LANZADERA_ADMIN_EMAIL: LUCIA }],
  ])("se niega %s y no cambia nada", LIMITE, async (_caso, cambio) => {
    app = await crearApp();
    const antes = await foto();
    const r = enlaceAdmin(cambio);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("enlace-admin: rechazado");
    expect(await foto()).toEqual(antes);
  });

  it("se niega con una persona administradora que no está activa", LIMITE, async () => {
    app = await crearApp();
    await ponerPersona(MARTA, { activado: 0 });
    const antes = await foto();
    const r = enlaceAdmin();
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(await foto()).toEqual(antes);
  });

  it("se niega con una persona administradora sin cuenta", LIMITE, async () => {
    app = await crearApp();
    const sinCuenta = correoNuevo();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
           esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta,
           paratareasprogramadas)
          VALUES (${sinCuenta}, 'Sin cuenta', -1, 0, 0, 'Sí', -1, 0, 0, 0)`.execute(db),
    );
    const antes = await foto();
    const r = enlaceAdmin({ LANZADERA_ADMIN_EMAIL: sinCuenta });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(await foto()).toEqual(antes);
  });

  it("nunca pide ni muestra contraseñas", LIMITE, async () => {
    app = await crearApp();
    const r = enlaceAdmin({ LANZADERA_ADMIN_PASSWORD: "no-debe-aparecer-nunca" });
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain("no-debe-aparecer-nunca");
  });
});
