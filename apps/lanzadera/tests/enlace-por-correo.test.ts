import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  auditoriaDeEnlaces,
  cola,
  DIRECCION,
  ENCENDIDO,
  enlaces,
  esperarCola,
  foto,
  idDe,
  olvido,
  PRUEBAS,
  REALES,
  sha,
  sinCola,
  tokenDe,
  usarEnlace,
  vaciar,
} from "./apoyo-enlace-correo.js";
import {
  contrasenaNueva,
  crearApp,
  IVAN,
  JORGE,
  LUCIA,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

/*
 * F056: quien administra envía por correo el enlace de acceso de una persona, desde su ficha. El enlace no se le muestra.
 */
const HORA = 3_600_000;

let app: FastifyInstance | undefined;
let ahora: Date;
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await vaciar();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function arrancar(
  opciones: { correo?: typeof REALES; enlace?: typeof ENCENDIDO | undefined } = {},
) {
  const memoria = registroEnMemoria();
  app = await crearApp(
    () => ahora,
    undefined,
    undefined,
    undefined,
    undefined,
    memoria.logger,
    opciones.correo ?? REALES,
    "enlace" in opciones ? opciones.enlace : ENCENDIDO,
  );
  return { app, ...memoria };
}
const enviar = (a: FastifyInstance, cookie: string | undefined, id: number | string, extra = {}) =>
  a.inject({
    method: "POST",
    url: `/api/admin/personas/${id}/enlace-correo`,
    headers: cookie ? { cookie, ...extra } : {},
  });

describe("S11, S12 · quien administra lo envía", () => {
  it("encola el correo para la persona, no muestra el enlace y audita con el medio y quien lo envió", async () => {
    const { app: a, lineas } = await arrancar();
    await ponerPersona(MARTA, { usuariored: "uprueba01" });
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    const r = await enviar(a, cookie, id);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      enviado: true,
      expiraEn: new Date(ahora.getTime() + 24 * HORA).toISOString(),
    });
    expect(r.headers["cache-control"]).toBe("no-store");

    const [fila, ...otras] = await cola();
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({
      aplicacion: "Lanzadera",
      originador: "uprueba01",
      destinatarios: LUCIA,
      destinatariosconcopia: null,
      destinatariosconcopiaoculta: null,
      cuerpohtml: 0,
    });
    const token = tokenDe(fila?.cuerpo ?? null);
    for (const dato of [token, DIRECCION, "acceso#"]) expect(r.body).not.toContain(dato);

    const marta = await idDe(MARTA);
    expect(await enlaces()).toMatchObject([
      { usuario_id: id, creado_por: marta, token_hash: sha(token), usado_en: null },
    ]);
    const auditoria = await auditoriaDeEnlaces();
    expect(auditoria).toMatchObject([
      { actor_id: marta, sujeto_id: id, detalle: { canceladas: 0, medio: "correo" } },
    ]);
    const texto = JSON.stringify(auditoria) + lineas.join("");
    for (const dato of [token, LUCIA, DIRECCION, "Persona Prueba25"]) {
      expect(texto, dato).not.toContain(dato);
    }
    // El enlace sirve.
    expect((await usarEnlace(a, token, contrasenaNueva())).statusCode).toBe(204);
  });

  it("el enlace en pantalla sigue como era: se muestra, no lleva medio y cancela el del correo", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    await enviar(a, cookie, id);
    const [fila] = await cola();
    const pantalla = await a.inject({
      method: "POST",
      url: `/api/admin/personas/${id}/enlace`,
      headers: { cookie },
    });
    expect(pantalla.statusCode).toBe(201);
    expect(Object.keys(pantalla.json()).sort()).toEqual(["expiraEn", "token"]);
    expect((await auditoriaDeEnlaces()).map((x) => x.detalle)).toEqual([
      { canceladas: 0, medio: "correo" },
      { canceladas: 1 },
    ]);
    expect((await usarEnlace(a, tokenDe(fila?.cuerpo ?? null), contrasenaNueva())).statusCode).toBe(
      400,
    );
    expect((await usarEnlace(a, pantalla.json().token, contrasenaNueva())).statusCode).toBe(204);
  });

  it("tres por hora y persona (también con los de «He olvidado mi contraseña»): el cuarto da 429 y no cambia nada", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    expect((await enviar(a, cookie, id)).statusCode).toBe(200);
    await olvido(a, LUCIA);
    expect(await esperarCola(2)).toHaveLength(2);
    expect((await enviar(a, cookie, id)).statusCode).toBe(200);
    const antes = await foto();
    const r = await enviar(a, cookie, id);
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toContain("tres enlaces");
    expect(await foto()).toEqual(antes);
    // Otra persona no cuenta.
    expect((await enviar(a, cookie, await idDe(JORGE))).statusCode).toBe(200);
    // Pasada la hora, vuelve a valer.
    ahora = new Date(ahora.getTime() + HORA + 1000);
    const { cookie: nueva } = await sesionDe(a, MARTA);
    expect((await enviar(a, nueva, id)).statusCode).toBe(200);
  });
});

describe("S11 · las mismas reglas que el enlace en pantalla", () => {
  it("sin sesión 401, sin ser administradora 403, y no cambia nada", async () => {
    const { app: a } = await arrancar();
    const id = await idDe(JORGE);
    const antes = await foto();
    expect((await enviar(a, undefined, id)).statusCode).toBe(401);
    const { cookie } = await sesionDe(a, LUCIA);
    expect((await enviar(a, cookie, id)).statusCode).toBe(403);
    expect(await foto()).toEqual(antes);
  });

  it("durante «Ver como» y «Actuar como» responde 403 y no cambia nada", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const sujetoId = await idDe(LUCIA);
    const inicio = await a.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId, motivo: "Comprobar el envío de enlaces", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const antes = await foto();
    expect((await enviar(a, cookie, sujetoId)).statusCode).toBe(403);
    const actuar = await a.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir el error con su perfil" },
    });
    expect(actuar.statusCode).toBe(200);
    expect((await enviar(a, cookie, sujetoId, { "x-confirmar-actuar": "1" })).statusCode).toBe(403);
    expect(await foto()).toEqual(antes);
  });

  it("a otra persona administradora, y a una misma, no: nunca por la cola", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const antes = await foto();
    const otra = await enviar(a, cookie, await idDe(IVAN));
    expect(otra.statusCode).toBe(403);
    expect(otra.json().error).toContain("administradora");
    const propia = await enviar(a, cookie, await idDe(MARTA));
    expect(propia.statusCode).toBe(403);
    expect(propia.json().error).toContain("administradora");
    expect(await foto()).toEqual(antes);
  });

  it("a quien no está activo, 409; a quien no existe, 404; con un identificador malo, 400", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    await ponerPersona(JORGE, { activado: 0 });
    const antes = await foto();
    const inactiva = await enviar(a, cookie, await idDe(JORGE));
    expect(inactiva.statusCode).toBe(409);
    expect(inactiva.json().error).toContain("no está activa");
    expect((await enviar(a, cookie, 999_999)).statusCode).toBe(404);
    expect((await enviar(a, cookie, "abc")).statusCode).toBe(400);
    expect(await foto()).toEqual(antes);
  });
});

describe("S6 · apagada, no existe", () => {
  it("responde 404, también a quien administra, y no cambia nada", async () => {
    const { app: a } = await arrancar({ enlace: undefined });
    const { cookie } = await sesionDe(a, MARTA);
    const antes = await foto();
    expect((await enviar(a, cookie, await idDe(LUCIA))).statusCode).toBe(404);
    expect(await foto()).toEqual(antes);
  });
});

describe("S10 · en pruebas no se envía a quien administra", () => {
  it("dice que no se ha enviado, no crea enlace ni correo, y el enlace en pantalla sigue ahí", async () => {
    const { app: a } = await arrancar({ correo: PRUEBAS });
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    const antes = await foto();
    const r = await enviar(a, cookie, id);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ enviado: false, motivo: "pruebas" });
    expect(await foto()).toEqual(antes);
    const pantalla = await a.inject({
      method: "POST",
      url: `/api/admin/personas/${id}/enlace`,
      headers: { cookie },
    });
    expect(pantalla.statusCode).toBe(201);
    expect(await cola()).toEqual([]);
  });
});

describe("S9 · si falla la cola no queda nada a medias", () => {
  it("responde que no se ha enviado, el enlace anterior sigue valiendo y no hay datos en el registro", async () => {
    const { app: a, lineas, eventos } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    const previo = (
      await a.inject({
        method: "POST",
        url: `/api/admin/personas/${id}/enlace`,
        headers: { cookie },
      })
    ).json().token as string;
    const antes = await foto();
    const r = await sinCola(() => enviar(a, cookie, id));
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toContain("No se ha enviado");
    expect(await foto()).toEqual(antes);
    const fallo = eventos().find((e) => e.event.action === "enlace_correo.fallo");
    // Solo el código de la base (la cola no existe: 42P01), ni el mensaje ni el error.
    expect(fallo.details).toEqual({ codigo_postgres: "42P01" });
    expect(fallo.error).toBeUndefined();
    const registro = lineas.join("");
    for (const dato of [LUCIA, previo, "Persona Prueba25", "acceso#"]) {
      expect(registro, dato).not.toContain(dato);
    }
    expect((await usarEnlace(a, previo, contrasenaNueva())).statusCode).toBe(204);
  });
});
