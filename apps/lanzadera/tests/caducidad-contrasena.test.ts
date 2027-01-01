import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diasHastaCaducar } from "../src/server/caducidad.js";
import { loadConfig } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import {
  conBd,
  construirApp,
  crearApp,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  SESSION_SECRET,
  sesionDe,
  urlDelRol,
  vaciarLegacy,
} from "./helpers.js";

describe("diasHastaCaducar: días naturales de Madrid, y el último todavía vale", () => {
  it.each<[string, string, string, number, number]>([
    ["el mismo día", "2030-01-10T09:00:00Z", "2030-01-10T20:00:00Z", 90, 90],
    ["el último día, a las 23:59:59", "2030-01-10T09:00:00Z", "2030-04-10T21:59:59Z", 90, 0],
    ["al día siguiente, a las 0:00", "2030-01-10T09:00:00Z", "2030-04-10T22:00:00Z", 90, -1],
    ["vencida hace tiempo", "2030-01-10T09:00:00Z", "2031-01-10T09:00:00Z", 90, -275],
    ["marzo, el día de 23 horas", "2030-03-30T23:00:00Z", "2030-03-31T21:59:59Z", 30, 30],
    ["marzo, 23 horas después", "2030-03-30T23:00:00Z", "2030-03-31T22:00:00Z", 30, 29],
    ["octubre, 24 horas después", "2030-10-26T22:30:00Z", "2030-10-27T22:30:00Z", 30, 30],
    ["octubre, el día siguiente", "2030-10-26T22:30:00Z", "2030-10-27T23:00:00Z", 30, 29],
    ["otro día en UTC, no en Madrid", "2030-01-09T23:30:00Z", "2030-01-10T22:59:59Z", 30, 30],
    ["otro día en Madrid, no en UTC", "2030-01-10T22:59:59Z", "2030-01-10T23:00:00Z", 30, 29],
    ["el cambio de año", "2029-12-31T22:59:59Z", "2029-12-31T23:00:00Z", 30, 29],
  ])("%s", (_caso, desde, ahora, plazoDias, dias) => {
    const p = { desde: new Date(desde), ahora: new Date(ahora), plazoDias, nuncaCaduca: false };
    expect(diasHastaCaducar(p)).toBe(dias);
    // Ni exenta ni sin plazo caduca nunca.
    expect(diasHastaCaducar({ ...p, nuncaCaduca: true })).toBeNull();
    expect(diasHastaCaducar({ ...p, plazoDias: undefined })).toBeNull();
  });
});

describe("CONTRASENA_CADUCA_DIAS", () => {
  const dias = (valor?: string) =>
    loadConfig({ DATABASE_URL: "postgres://x", SESSION_SECRET, CONTRASENA_CADUCA_DIAS: valor })
      .contrasenaCaducaDias;

  it("sin definir o vacía, no caduca; de 30 a 365, esos días", () => {
    for (const vacia of [undefined, "", "  "]) expect(dias(vacia)).toBeUndefined();
    for (const [valor, n] of [
      ["30", 30],
      [" 90 ", 90],
      ["365", 365],
    ] as const)
      expect(dias(valor)).toBe(n);
  });

  it.each(["0", "29", "366", "900", "-90", "90.5", "9e1", "90 días", "no"])(
    "«%s» impide arrancar, y el error nombra la variable",
    (valor) => {
      expect(() => dias(valor)).toThrow(
        "CONTRASENA_CADUCA_DIAS: un número entero de días, de 30 a 365; vacía, la contraseña no caduca",
      );
    },
  );
});

describe("los días, en la ficha y en «Mi perfil»", () => {
  const AHORA = new Date("2030-03-01T10:00:00Z");
  let app: FastifyInstance;
  const abrir = async (contrasenaCaducaDias?: number) => {
    await app?.close();
    app = await construirApp({
      commit: "test",
      db: createDb(urlDelRol()),
      sessionSecret: SESSION_SECRET,
      ahora: () => AHORA,
      contrasenaCaducaDias,
    });
  };
  beforeEach(async () => {
    await limpiarSuplantaciones();
    await vaciarLegacy();
    app = await crearApp();
    // Quien administra, en plazo: si no, no entraría.
    await conBd((db) => db.updateTable("usuarios").set({ contrasena_desde: AHORA }).execute());
    await conBd((db) =>
      db
        .updateTable("usuarios")
        .set({ contrasena_desde: new Date("2029-12-02T10:00:00Z") })
        .where("email", "=", LUCIA)
        .execute(),
    );
  });
  afterEach(async () => {
    await app.close();
    await vaciarLegacy();
  });
  const pedir = async (quien: string, url: string) => {
    const res = await app.inject({ url, headers: (await sesionDe(app, quien)) as never });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).not.toMatch(/desde|2029-12-02/i);
    return res.json();
  };
  const deLucia = async () => {
    const { id } = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    return [
      await pedir(MARTA, `/api/admin/personas/${id}/ficha`),
      await pedir(LUCIA, "/api/perfil"),
    ];
  };

  it("con plazo, los que quedan; exenta, null; sin plazo, nada", async () => {
    await abrir(90);
    for (const datos of await deLucia()) expect(datos.diasContrasena).toBe(1);
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    for (const datos of await deLucia()) expect(datos.diasContrasena).toBeNull();
    await abrir();
    for (const datos of await deLucia()) expect(datos).not.toHaveProperty("diasContrasena");
  });

  it("a quien no está activada no se le calcula, como en el Access", async () => {
    await abrir(90);
    await ponerPersona(LUCIA, { activado: 0 });
    const { id } = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    const ficha = await pedir(MARTA, `/api/admin/personas/${id}/ficha`);
    expect(ficha).not.toHaveProperty("diasContrasena");
  });

  it("sin cuenta en la web no hay días, y la ficha mostrada sirve para reactivarla", async () => {
    await abrir(90);
    const id = await conBd(async (db) => {
      const { rows } = await sql<{ id: number }>`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, matricula, usuariored, activado)
        VALUES ('sin-cuenta@ejemplo.invalid', 'Persona Prueba70', 'M-70', 'uprueba70', 0)
        RETURNING id`.execute(db);
      return rows[0]?.id;
    });
    const ruta = `/api/admin/personas-sin-cuenta/${id}`;
    const anterior = await pedir(MARTA, `${ruta}/ficha`);
    expect(anterior).not.toHaveProperty("diasContrasena");
    const res = await app.inject({
      method: "POST",
      url: `${ruta}/reactivar`,
      headers: (await sesionDe(app, MARTA)) as never,
      payload: { anterior },
    });
    expect(res.statusCode, res.body).toBe(204);
  });
});
