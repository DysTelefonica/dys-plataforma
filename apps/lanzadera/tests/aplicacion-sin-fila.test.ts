import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import { ponerAplicacionesLegacy } from "../src/server/seed-datos.js";
import {
  abrirAplicacion,
  conBd,
  correoNuevo,
  darAcceso,
  injectSinOrigen,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  nombreNuevo,
  obligatorios,
  sesionDe,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, crearAppConTokens } from "./tokens-ayudas.js";

/* Una aplicación de `config/aplicaciones.json` cuya fila falta en `tbaplicaciones`. La siembra repone las filas. */
const EXPEDIENTES = 19;
const SEGURIDAD = 16;
const LEER_EXPEDIENTES = "expedientes.expedientes:leer";

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let marta: Cabeceras & { cookie: string };
let lucia: Cabeceras & { cookie: string };
let luciaId: number;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "sin-fila-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearAppConTokens([MARTA, LUCIA], { clavesPase: claves });
  [marta, lucia] = [await sesionDe(app, MARTA), await sesionDe(app, LUCIA)];
  luciaId = await conBd(
    async (db) =>
      (
        await db
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", LUCIA)
          .executeTakeFirstOrThrow()
      ).id,
  );
});
afterEach(() => app.close());

/** Con la fila se van también los permisos que hubiera sobre ella (la clave ajena borra en cascada). */
const quitarFila = (id: number) =>
  conBd((db) =>
    sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`.execute(db),
  );
const ponerFilas = () => conBd((db) => ponerAplicacionesLegacy(db));

const crearToken = async (headers: Cabeceras, correo: string, ambitos: string[]) => {
  const payload = { nombre: "Asistente", dias: 90, ambitos, contrasena: CONTRASENA(correo) };
  const res = await app.inject({ method: "POST", url: "/api/tokens", headers, payload });
  expect(res.statusCode, res.body).toBe(201);
  return { authorization: `Bearer ${res.json().valor}` };
};
const leer = async (url: string, headers: Cabeceras) => {
  const res = await app.inject({ url, headers });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const clavesDe = (cuerpo: { aplicaciones: { clave: string }[] }) =>
  cuerpo.aplicaciones.map((a) => a.clave);

describe("el pase", () => {
  const conToken = (token: Cabeceras) =>
    app.inject({
      url: "/api/interno/pase",
      headers: { ...token, "x-puerta-aplicacion": "expedientes", "x-puerta-metodo": "GET" },
    });

  it("se niega a todas las personas, también con token, y vuelve a darse cuando está la fila", async () => {
    const tokenMarta = await crearToken(marta, MARTA, [LEER_EXPEDIENTES]);
    const tokenLucia = await crearToken(lucia, LUCIA, [LEER_EXPEDIENTES]);
    const estados = async () => [
      (await abrirAplicacion(app, marta.cookie, "expedientes")).statusCode,
      (await abrirAplicacion(app, lucia.cookie, "expedientes")).statusCode,
      (await conToken(tokenMarta)).statusCode,
      (await conToken(tokenLucia)).statusCode,
    ];
    expect(await estados()).toEqual([204, 204, 204, 204]);

    await quitarFila(EXPEDIENTES);
    for (const { cookie } of [marta, lucia]) {
      const res = await abrirAplicacion(app, cookie, "expedientes");
      expect(res.statusCode).toBe(403);
      expect(res.body).toBe("");
      expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    }
    for (const token of [tokenMarta, tokenLucia]) {
      const res = await conToken(token);
      expect(res.statusCode).toBe(401);
      expect(res.headers["x-puerta-token-codigo"]).toBe("token_sin_ambito");
      expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    }
    const entradas = await conBd((db) =>
      db.selectFrom("entradas_aplicacion").select("resultado").orderBy("id").execute(),
    );
    expect(entradas.slice(-2)).toEqual([{ resultado: "sin_acceso" }, { resultado: "sin_acceso" }]);
    // Las demás aplicaciones y los servicios comunes, como siempre.
    for (const otra of ["nc", "servicios-comunes"]) {
      expect((await abrirAplicacion(app, marta.cookie, otra)).statusCode, otra).toBe(204);
    }

    await ponerFilas();
    await darAcceso(LUCIA, "expedientes");
    expect(await estados()).toEqual([204, 204, 204, 204]);
  });

  it.each(["ver", "actuar"])("tampoco se da durante una suplantación, en «%s»", async (modo) => {
    const suplantar = async (url: string, payload: object) => {
      const res = await app.inject({ method: "POST", url, headers: marta, payload });
      expect(res.statusCode, res.body).toBeLessThan(300);
    };
    const motivo = "Comprobar el pase";
    await suplantar("/api/suplantacion", { sujetoId: luciaId, motivo, minutos: 15 });
    if (modo === "actuar") await suplantar("/api/suplantacion/actuar", { motivo });
    expect((await abrirAplicacion(app, marta.cookie, "expedientes")).statusCode).toBe(204);

    await quitarFila(EXPEDIENTES);
    const res = await abrirAplicacion(app, marta.cookie, "expedientes");
    expect(res.statusCode).toBe(403);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
  });

  it("tampoco se ofrece al crear un token ni a quien ya lo tiene", async () => {
    const token = await crearToken(marta, MARTA, [LEER_EXPEDIENTES, "tablero.tareas:leer"]);
    const ofrecidas = async () => [
      clavesDe(await leer("/api/tokens/catalogo", marta)),
      clavesDe(await leer("/api/token/yo", token)),
    ];
    expect(await ofrecidas()).toEqual([
      ["tablero", "expedientes", "nc", "personas", "permisos"],
      ["tablero", "expedientes"],
    ]);
    await quitarFila(EXPEDIENTES);
    expect(await ofrecidas()).toEqual([["tablero", "nc", "personas", "permisos"], ["tablero"]]);
  });
});

describe("los permisos", () => {
  const marcados = {
    EsUsuarioAdministrador: false,
    EsUsuarioCalidad: true,
    EsUsuarioEconomia: false,
    EsUsuarioSecretaria: false,
    EsUsuarioTecnico: false,
    EsUsuarioCalidadAvisos: false,
  };
  const permisosDe = async () =>
    (await leer(`/api/admin/personas/${luciaId}/permisos`, marta)) as {
      aplicaciones: { clave: string; idAplicacion: number; valores: unknown }[];
    };

  /** Todo lo que puede cambiar una de estas peticiones, con la auditoría de administración. */
  const foto = () =>
    conBd(async (db) => {
      const legacy = async (tabla: string) =>
        (
          await sql`SELECT * FROM ${sql.table(`lanzadera_legacy.${tabla}`)} ORDER BY 1, 2`.execute(
            db,
          )
        ).rows;
      return {
        usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
        aplicaciones: await legacy("tbaplicaciones"),
        personas: await legacy("tbusuariosaplicaciones"),
        permisos: await legacy("tbusuariosaplicacionespermisos"),
        auditoria: await db
          .selectFrom("auditoria_administracion")
          .selectAll()
          .orderBy("id")
          .execute(),
        confirmaciones: await db
          .selectFrom("confirmaciones_pendientes")
          .selectAll()
          .orderBy("id")
          .execute(),
      };
    });

  it("ni en la lista de una persona ni en las opciones del alta sale la aplicación", async () => {
    const listas = async () => [
      clavesDe(await permisosDe()),
      clavesDe(await leer("/api/admin/alta/opciones", marta)),
    ];
    const antes = await listas();
    for (const lista of antes) expect(lista).toHaveLength(12);
    await quitarFila(EXPEDIENTES);
    expect(await listas()).toEqual(antes.map((l) => l.filter((c) => c !== "expedientes")));
  });

  /** Lucía tiene permiso en Expedientes y no en Seguridad. */
  it.each([
    ["dar", "PUT", SEGURIDAD, "«Seguridad» (16)"],
    ["cambiar", "PUT", EXPEDIENTES, "«Expedientes» (19)"],
    ["quitar", "DELETE", EXPEDIENTES, "«Expedientes» (19)"],
    ["registrar a una persona con ellos", "POST", EXPEDIENTES, "«Expedientes» (19)"],
  ] as const)(
    "%s: por pantalla, con token y al confirmar responde 409 y no cambia nada",
    async (_caso, method, id, nombre) => {
      const anterior = (await permisosDe()).aplicaciones.find(
        (a) => a.idAplicacion === id,
      )?.valores;
      const peticion =
        method === "POST"
          ? {
              method,
              url: "/api/admin/personas",
              payload: {
                correo: correoNuevo(),
                nombre: nombreNuevo(),
                ...obligatorios(),
                permisos: [{ idAplicacion: id, permisos: marcados }],
              },
            }
          : {
              method,
              url: `/api/admin/personas/${luciaId}/permisos/${id}`,
              payload: method === "PUT" ? { anterior, nuevo: marcados } : { anterior },
            };
      const token = await crearToken(marta, MARTA, [
        "personas.registro:cambiar",
        "permisos.aplicaciones:cambiar",
      ]);
      const pedida = await injectSinOrigen(app, { ...peticion, headers: token });
      expect(pedida.statusCode, pedida.body).toBe(202);

      await quitarFila(id);
      const error = `Falta en los datos trasladados del Access: ${nombre}. No se ha guardado ningún cambio; hasta que se complete el traslado no se pueden dar, cambiar ni quitar permisos ahí.`;
      const antes = await foto();
      for (const res of [
        await app.inject({ ...peticion, headers: marta }),
        await injectSinOrigen(app, { ...peticion, headers: token }),
      ]) {
        expect(res.statusCode, res.body).toBe(409);
        expect(res.json()).toEqual({ error });
      }
      expect(await foto()).toEqual(antes);

      const res = await app.inject({
        method: "POST",
        url: `/api/confirmaciones/${pedida.json().confirmacionId}/confirmar`,
        headers: marta,
      });
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ codigo: "confirmacion_obsoleta", error });
      // Como en cualquier rechazo al confirmar, solo la propia confirmación queda obsoleta.
      const { confirmaciones, ...resto } = await foto();
      expect({ ...resto, confirmaciones: antes.confirmaciones }).toEqual(antes);
      expect(confirmaciones.map((c) => c.estado)).toEqual(["obsoleta"]);
    },
  );

  const poner = (id: number, anterior: unknown) =>
    app.inject({
      method: "PUT",
      url: `/api/admin/personas/${luciaId}/permisos/${id}`,
      headers: marta,
      payload: { anterior, nuevo: marcados },
    });
  const guardados = async (id: number) =>
    (await permisosDe()).aplicaciones.find((a) => a.idAplicacion === id)?.valores;

  it("mientras falta una fila, los de las demás aplicaciones se cambian y se guardan", async () => {
    await quitarFila(SEGURIDAD);
    const anterior = await guardados(EXPEDIENTES);
    expect(anterior).toMatchObject({ EsUsuarioTecnico: "Sí", EsUsuarioCalidad: "No" });
    const res = await poner(EXPEDIENTES, anterior);
    expect(res.statusCode, res.body).toBe(200);
    expect(await guardados(EXPEDIENTES)).toMatchObject({
      EsUsuarioTecnico: "No",
      EsUsuarioCalidad: "Sí",
    });
  });

  it("dar: se rechaza sin la fila y, en cuanto está, se guarda y la aplicación se abre", async () => {
    await quitarFila(SEGURIDAD);
    expect((await poner(SEGURIDAD, null)).statusCode).toBe(409);
    await ponerFilas();
    expect(await guardados(SEGURIDAD)).toBeNull();
    const res = await poner(SEGURIDAD, null);
    expect(res.statusCode, res.body).toBe(200);
    expect(await guardados(SEGURIDAD)).toMatchObject({ EsUsuarioCalidad: "Sí" });
    expect((await abrirAplicacion(app, lucia.cookie, "seguridad")).statusCode).toBe(204);
  });
});
