import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { conBd, crearApp, injectSinOrigen, LUCIA, MARTA, sesionDe } from "./helpers.js";

const HOST = "lanzadera.ejemplo.invalid";
const RECHAZO = { error: "Petición rechazada: viene de otro sitio." };

let app: FastifyInstance;
beforeEach(async () => {
  app = await crearApp();
});
afterEach(() => app.close());

/** Todo lo que puede escribir una de estas rutas: tras un rechazo, nada ha cambiado. */
const foto = () =>
  conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    sesiones: await db.selectFrom("sesiones").selectAll().orderBy("id").execute(),
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
    avisos: await db.selectFrom("avisos_usuario").selectAll().orderBy("id").execute(),
    suplantaciones: await db.selectFrom("suplantaciones").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
  }));

const idDe = (correo: string) =>
  conBd(async (db) =>
    Number(
      (
        await db
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", correo)
          .executeTakeFirstOrThrow()
      ).id,
    ),
  );

/** Las escrituras sin cuerpo: lo único que las protege es el origen. Con el éxito que dan con la sesión de la administradora. */
const RUTAS = [
  { nombre: "/api/auth/logout", url: async () => "/api/auth/logout", exito: 204 },
  {
    nombre: "/api/suplantacion/salir",
    url: async () => "/api/suplantacion/salir",
    exito: 409,
  },
  { nombre: "/api/avisos/:id/leido", url: async () => "/api/avisos/999999/leido", exito: 404 },
  {
    nombre: "/api/admin/personas/:id/enlace",
    url: async () => `/api/admin/personas/${await idDe(LUCIA)}/enlace`,
    exito: 201,
  },
] as const;

describe.each(RUTAS)("origen de la escritura $nombre", ({ url, exito }) => {
  const pedir = async (cabeceras: Record<string, string>) => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    const res = await injectSinOrigen(app, {
      method: "POST",
      url: await url(),
      headers: { host: HOST, cookie, ...cabeceras },
    });
    return { res, antes };
  };

  it.each([
    ["Origin de otro sitio", { origin: "https://intruso.ejemplo.invalid" }],
    ["Origin con el mismo host y otro puerto", { origin: `https://${HOST}:8443` }],
    ["Origin opaco", { origin: "null" }],
    ["sin Origin ni Sec-Fetch-Site", {}],
    ["Sec-Fetch-Site same-site", { "sec-fetch-site": "same-site" }],
    ["Sec-Fetch-Site cross-site", { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site none", { "sec-fetch-site": "none" }],
    [
      "Sec-Fetch-Site cross-site aunque Origin coincida",
      { "sec-fetch-site": "cross-site", origin: `https://${HOST}` },
    ],
  ])("%s: 403 y nada cambia", async (_caso, cabeceras) => {
    const { res, antes } = await pedir(cabeceras);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(RECHAZO);
    expect(await foto()).toEqual(antes);
  });

  it.each([
    ["Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
    ["Origin igual al host, sin Sec-Fetch-Site", { origin: `https://${HOST}` }],
  ])("%s: la petición llega a la ruta", async (_caso, cabeceras) => {
    const { res } = await pedir(cabeceras);
    expect(res.statusCode).toBe(exito);
  });
});
