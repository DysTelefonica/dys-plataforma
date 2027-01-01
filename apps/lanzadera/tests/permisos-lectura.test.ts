import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CORREO_REPETIDO } from "../src/server/permisos-personas.js";
import { ponerAplicacionesLegacy } from "../src/server/seed-datos.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import {
  conBd,
  ELENA,
  fijarPermisos,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  sesionDe,
  vaciarLegacy,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, crearAppConTokens } from "./tokens-ayudas.js";

/* Ver los permisos guardados de quien no se le pueden cambiar. Expedientes y Condor están en el catálogo; 77, no. */
const EXPEDIENTES = 19;
const CONDOR = 23;
const AJENA = 77;
const SIN_CUENTA = "solo-access@ejemplo.invalid";
const BAJA = "2029-06-01 09:00:00";
type Cambios = Record<string, string | number>;
const ESTADOS: [string, Cambios, { administrador: boolean; activado: boolean }][] = [
  ["desactivada", { activado: 0 }, { administrador: false, activado: false }],
  ["dada de baja", { fechabaja: BAJA }, { administrador: false, activado: false }],
  ["bloqueada", { fechabloqueo: BAJA }, { administrador: false, activado: false }],
  ["administradora", { esadministrador: "Sí" }, { administrador: true, activado: true }],
];

let app: FastifyInstance;
let marta: Cabeceras;
let luciaId: number;
let accessId: number;

beforeEach(async () => {
  await limpiarSuplantaciones();
  await vaciarLegacy();
  app = await crearAppConTokens([MARTA]);
  marta = await sesionDe(app, MARTA);
  await conBd(async (db) => {
    const cuenta = db.selectFrom("usuarios").select("id").where("email", "=", LUCIA);
    luciaId = (await cuenta.executeTakeFirstOrThrow()).id;
    const { rows } = await sql<{ id: number }>`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (correousuario, activado) VALUES (${SIN_CUENTA}, -1) RETURNING id`.execute(db);
    accessId = rows[0]?.id ?? 0;
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(db);
  });
  for (const correo of [LUCIA, SIN_CUENTA]) {
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí", esusuariosinacceso: "Sí" });
  }
});
afterEach(() => app.close());

const deCuenta = (id: number | string = luciaId) => `/api/admin/personas/${id}/permisos-guardados`;
const deAccess = (id: number | string = accessId) =>
  `/api/admin/personas-sin-cuenta/${id}/permisos`;
const deSiempre = (resto = "") => `/api/admin/personas/${luciaId}/permisos${resto}`;
const get = (url: string, headers: Cabeceras = marta) => app.inject({ url, headers });
const guardados = { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true };
const foto = () =>
  conBd(async (db) => ({
    permisos: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY 1, 2`.execute(
        db,
      )
    ).rows,
    personas: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY id`.execute(db)
    ).rows,
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    pendientes: await db.selectFrom("confirmaciones_pendientes").selectAll().execute(),
  }));

describe("ver los permisos guardados", () => {
  it.each(ESTADOS)("de una persona %s, con cuenta y sin ella", async (_caso, cambios, estado) => {
    for (const [correo, url] of [
      [LUCIA, deCuenta()],
      [SIN_CUENTA, deAccess()],
    ] as const) {
      // El correo guardado en Access, con otras mayúsculas y espacios: sus permisos se siguen viendo.
      await ponerPersona(correo, { ...cambios, correousuario: ` ${correo.toUpperCase()} ` });
      const res = await get(url);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      const { aplicaciones, ...resto } = res.json();
      // La igualdad exacta comprueba también que no viaja ningún otro dato de la persona.
      expect(resto).toEqual(estado);
      expect(aplicaciones).toHaveLength(12);
      expect(aplicaciones.filter((a: { permisos: unknown }) => a.permisos)).toEqual([
        {
          clave: "expedientes",
          nombre: "Expedientes",
          permisos: { ...NINGUN_PERMISO, ...guardados },
        },
      ]);
    }
  });

  it("no enseña, como con las personas activas, una aplicación sin fila ni una desconocida", async () => {
    await fijarPermisos(LUCIA, AJENA, { esusuariotecnico: "Sí" });
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${CONDOR}`.execute(db),
    );
    try {
      const claves = async (url: string) =>
        (await get(url)).json().aplicaciones.map((a: { clave: string }) => a.clave);
      const activa = await claves(deSiempre());
      await ponerPersona(LUCIA, { activado: 0 });
      expect(activa).toHaveLength(11);
      expect(await claves(deCuenta())).toEqual(activa);
      expect(await claves(deAccess())).toEqual(activa);
    } finally {
      await conBd((db) => ponerAplicacionesLegacy(db));
    }
  });

  it("con el correo repetido dice por qué no se pueden ver; un identificador que no vale, 400 o 404", async () => {
    for (const correo of [LUCIA, SIN_CUENTA]) {
      await conBd((db) =>
        sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, activado)
          VALUES (${correo.toUpperCase()}, -1)`.execute(db),
      );
    }
    for (const url of [deCuenta(), deAccess()]) {
      const res = await get(url);
      expect([res.statusCode, res.json()]).toEqual([409, { error: CORREO_REPETIDO }]);
    }
    for (const ruta of [deCuenta, deAccess]) {
      expect((await get(ruta(999_999))).statusCode).toBe(404);
      expect((await get(ruta("abc"))).statusCode).toBe(400);
    }
  });

  it("401 sin sesión y 403 a una persona corriente y a quien solo administra una aplicación", async () => {
    await fijarPermisos(ELENA, EXPEDIENTES, { esusuarioadministrador: "Sí" });
    const [lucia, elena] = [await sesionDe(app, LUCIA), await sesionDe(app, ELENA)];
    for (const url of [deCuenta(), deAccess()]) {
      expect((await get(url, {})).statusCode).toBe(401);
      expect((await get(url, lucia)).statusCode).toBe(403);
      expect((await get(url, elena)).statusCode).toBe(403);
    }
  });
});

describe("la edición y los tokens siguen como estaban", () => {
  const NUEVO = {
    EsUsuarioAdministrador: false,
    EsUsuarioCalidad: true,
    EsUsuarioEconomia: false,
    EsUsuarioSecretaria: false,
    EsUsuarioTecnico: false,
    EsUsuarioCalidadAvisos: false,
  };
  const ANTERIOR = {
    ...Object.fromEntries(Object.keys(NINGUN_PERMISO).map((i) => [i, null])),
    EsUsuarioTecnico: "Sí",
    EsUsuarioSinAcceso: "Sí",
  };
  const cambiar = (method: "PUT" | "DELETE", headers: Cabeceras, url = deSiempre("/19")) =>
    app.inject({
      method,
      url,
      headers,
      payload: { anterior: ANTERIOR, ...(method === "PUT" && { nuevo: NUEVO }) },
    });
  const crearToken = async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/tokens",
      headers: marta,
      payload: {
        nombre: "Asistente",
        dias: 90,
        ambitos: ["permisos.aplicaciones:cambiar"],
        contrasena: CONTRASENA(MARTA),
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { authorization: `Bearer ${res.json().valor}` };
  };

  it.each(ESTADOS)("de una persona %s, la web no cambia ni quita nada", async (_caso, cambios) => {
    await ponerPersona(LUCIA, cambios);
    const antes = await foto();
    for (const metodo of ["PUT", "DELETE"] as const) {
      expect((await cambiar(metodo, marta)).statusCode).toBe(409);
      for (const url of [deCuenta(), deAccess(), `${deAccess()}/19`]) {
        expect((await cambiar(metodo, marta, url)).statusCode, url).toBe(404);
      }
    }
    expect(await foto()).toEqual(antes);
  });

  it.each(ESTADOS)("de una persona %s, un token ni ve ni pide cambios", async (_caso, cambios) => {
    const token = await crearToken();
    expect((await get(deSiempre(), token)).statusCode).toBe(200);
    await ponerPersona(LUCIA, cambios);
    const antes = await foto();
    expect((await get(deSiempre(), token)).statusCode).toBe(409);
    for (const url of [deCuenta(), deAccess()]) {
      const res = await get(url, token);
      expect([res.statusCode, res.json().codigo]).toEqual([403, "token_no_admitido"]);
    }
    expect((await cambiar("PUT", token)).statusCode).toBe(409);
    expect((await cambiar("DELETE", token)).statusCode).toBe(409);
    expect(await foto()).toEqual(antes);
  });

  it.each(ESTADOS)("si pasa a estar %s, confirmar no cambia nada", async (_caso, cambios) => {
    const token = await crearToken();
    const pedidos = [await cambiar("PUT", token), await cambiar("DELETE", token)];
    expect(pedidos.map((r) => r.statusCode)).toEqual([202, 202]);
    await ponerPersona(LUCIA, cambios);
    const antes = await foto();
    for (const pedido of pedidos) {
      const url = `/api/confirmaciones/${pedido.json().confirmacionId}/confirmar`;
      const res = await app.inject({ method: "POST", url, headers: marta });
      expect([res.statusCode, res.json().codigo]).toEqual([409, "confirmacion_obsoleta"]);
    }
    const { pendientes, ...despues } = await foto();
    expect(pendientes.map((c) => c.estado)).toEqual(["obsoleta", "obsoleta"]);
    expect(despues).toEqual({
      permisos: antes.permisos,
      personas: antes.personas,
      auditoria: antes.auditoria,
    });
  });
});
