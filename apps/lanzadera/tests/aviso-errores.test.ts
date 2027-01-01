import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enMadrid } from "../src/server/aviso-bloqueo.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  cola,
  esperarCola,
  idDe,
  PRUEBAS,
  REALES,
  sinCola,
  vaciar,
} from "./apoyo-enlace-correo.js";
import {
  CREDENCIALES,
  conBd,
  construirApp,
  LUCIA,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

/*
 * El aviso al administrador de los errores inesperados: un correo por la cola común, como mucho uno por hora.
 * Todo se comprueba por la interfaz pública: las peticiones, la cola de correos y el registro.
 */
const DESTINO = "errores@ejemplo.invalid";
const HORA = 60 * 60 * 1000;
const MENSAJE_SECRETO = `fallo con ${LUCIA} y Persona Prueba25 y clave-secreta-123`;

/** Rutas que fallan (o no) de las formas que importan; no existen en la aplicación real. */
const rutas: FastifyPluginAsync = async (app) => {
  app.get("/api/prueba-error", async () => {
    throw new Error(MENSAJE_SECRETO);
  });
  app.get("/api/prueba-bd/:id", async () => {
    throw Object.assign(new Error(MENSAJE_SECRETO), { code: "42P01" });
  });
  app.get("/api/prueba-4xx", async () => {
    throw Object.assign(new Error(MENSAJE_SECRETO), { statusCode: 400 });
  });
  app.get("/api/prueba-503", async (_request, reply) =>
    reply.code(503).send({ error: "La ficha está ocupada." }),
  );
  app.post("/api/prueba-validacion", async (request, reply) => {
    if (typeof (request.body as { x?: unknown })?.x !== "string") {
      return reply.code(400).send({ error: "Falta x." });
    }
    return reply.send({ ok: true });
  });
};

let ahora: Date;
let app: FastifyInstance | undefined;
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await vaciar();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function arrancar(opciones: { correo?: typeof REALES; destino?: string | undefined } = {}) {
  const memoria = registroEnMemoria();
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  app = await construirApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora: () => ahora,
    logger: memoria.logger,
    correo: opciones.correo ?? REALES,
    correoErrores: "destino" in opciones ? opciones.destino : DESTINO,
    plugins: [rutas],
  });
  return { app, ...memoria };
}
const fallar = (a: FastifyInstance, url = "/api/prueba-error", headers = {}) =>
  a.inject({ method: "GET", url, headers });
const acciones = (eventos: () => { event: { action: string } }[]) =>
  eventos().map((e) => e.event.action);

describe("S4 · el mensaje", () => {
  it("lleva cuándo, método, plantilla de la ruta, correlación y código de la base, y nada más", async () => {
    const { app: a } = await arrancar();
    const r = await fallar(a, `/api/prueba-bd/12345?correo=${LUCIA}&clave=clave-secreta-123`, {
      cookie: "sid=cookie-secreta",
      authorization: "Bearer token-secreto",
    });
    expect(r.statusCode).toBe(500);
    const [correo, ...otros] = await esperarCola(1);
    expect(otros).toEqual([]);
    expect(correo?.aplicacion).toBe("Lanzadera");
    expect(correo?.destinatarios).toBe(DESTINO);
    expect(correo?.asunto).toBe("Error inesperado en la Lanzadera");
    expect(correo?.cuerpo).toBe(
      [
        "Estimado equipo de administración:",
        "",
        "La Lanzadera ha respondido con un error inesperado.",
        "",
        `Ocurrió el ${enMadrid(ahora)}.`,
        "Petición: GET /api/prueba-bd/:id",
        `Identificador de correlación: ${r.headers["x-correlation-id"]}`,
        "Código de error de PostgreSQL: 42P01",
        "",
        "Con el identificador de correlación puede localizarse el error en el registro de la aplicación.",
        "",
        "Un cordial saludo.",
      ].join("\r\n"),
    );
    const todo = JSON.stringify(correo);
    for (const dato of [
      LUCIA,
      "Persona Prueba25",
      "clave-secreta-123",
      "cookie-secreta",
      "token-secreto",
      "12345",
      "correo=",
      "Error:",
      "    at ",
    ]) {
      expect(todo, dato).not.toContain(dato);
    }
  });

  it("sin código de la base, no hay línea de código", async () => {
    const { app: a } = await arrancar();
    await fallar(a);
    const [correo] = await esperarCola(1);
    expect(correo?.cuerpo).toContain("Petición: GET /api/prueba-error\r\n");
    expect(correo?.cuerpo).not.toContain("PostgreSQL");
  });

  it("lleva como originador a quien tiene la sesión, aunque esté viendo como otra persona; sin sesión, a nadie", async () => {
    const { app: a } = await arrancar();
    await ponerPersona(MARTA, { usuariored: "uprueba01" });
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    const { cookie } = await sesionDe(a, MARTA);
    const ver = await a.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId: await idDe(LUCIA), motivo: "Comprobar el aviso", minutos: 15 },
    });
    expect(ver.statusCode, ver.body).toBe(201);
    await fallar(a, undefined, { cookie });
    expect((await esperarCola(1)).map((c) => c.originador)).toEqual(["uprueba01"]);
    ahora = new Date(ahora.getTime() + HORA);
    await fallar(a);
    expect((await esperarCola(2)).map((c) => c.originador)).toEqual(["uprueba01", null]);
  });

  it("al actuar por otra persona, el originador es ella", async () => {
    const { app: a } = await arrancar();
    await ponerPersona(MARTA, { usuariored: "uprueba01" });
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    const { cookie } = await sesionDe(a, MARTA);
    for (const [url, payload, estado] of [
      [
        "/api/suplantacion",
        { sujetoId: await idDe(LUCIA), motivo: "Comprobar el aviso", minutos: 15 },
        201,
      ],
      ["/api/suplantacion/actuar", { motivo: "Comprobar el aviso al actuar" }, 200],
    ] as const) {
      const res = await a.inject({ method: "POST", url, headers: { cookie }, payload });
      expect(res.statusCode, res.body).toBe(estado);
    }
    await fallar(a, undefined, { cookie });
    expect((await esperarCola(1)).map((c) => c.originador)).toEqual(["uprueba25"]);
  });

  it("si no se puede saber quién es, el aviso sale igual, sin originador", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const renombrar = (de: string, a: string) =>
      conBd((db) =>
        sql
          .raw(`ALTER TABLE lanzadera_legacy.tbusuariosaplicaciones RENAME COLUMN ${de} TO ${a}`)
          .execute(db),
      );
    await renombrar("usuariored", "apartada");
    try {
      expect((await fallar(a, undefined, { cookie })).statusCode).toBe(500);
      expect((await esperarCola(1)).map((c) => c.originador)).toEqual([null]);
    } finally {
      await renombrar("apartada", "usuariored");
    }
  });

  it("con varias direcciones, van todas", async () => {
    const { app: a } = await arrancar({ destino: "a@ejemplo.invalid;b@ejemplo.invalid" });
    await fallar(a);
    const [correo] = await esperarCola(1);
    expect(correo?.destinatarios).toBe("a@ejemplo.invalid;b@ejemplo.invalid");
  });
});

describe("el cuerpo del error inesperado", () => {
  it("lleva un texto fijo y el identificador de la petición que el registro anota con el error completo", async () => {
    const { app: a, eventos } = await arrancar();
    const r = await fallar(a);
    const [linea, ...otras] = eventos().filter((e) => e.event.action === "error");
    expect(otras).toEqual([]);
    expect(r.statusCode).toBe(500);
    expect(r.json()).toEqual({
      error: `Se ha producido un error interno. Identificador: ${linea.request.id}`,
    });
    expect(r.body).not.toContain("clave-secreta-123");
    expect(linea).toMatchObject({ error: { type: "Error" } });
  });

  it("un 4xx conserva el cuerpo de siempre", async () => {
    const { app: a } = await arrancar();
    const r = await fallar(a, "/api/prueba-4xx");
    expect([r.statusCode, r.json()]).toEqual([
      400,
      { statusCode: 400, code: undefined, error: "Bad Request", message: MENSAJE_SECRETO },
    ]);
  });
});

describe("S2 · solo los errores inesperados", () => {
  it("un 4xx, el 503 previsto y un rechazo de validación no avisan", async () => {
    const { app: a, eventos } = await arrancar();
    expect((await fallar(a, "/api/prueba-4xx")).statusCode).toBe(400);
    expect((await fallar(a, "/api/prueba-503")).statusCode).toBe(503);
    expect(
      (await a.inject({ method: "POST", url: "/api/prueba-validacion", payload: { x: 1 } }))
        .statusCode,
    ).toBe(400);
    expect((await fallar(a, "/api/no-existe")).statusCode).toBe(404);
    expect(
      (
        await a.inject({
          method: "POST",
          url: "/api/auth/login",
          headers: { "content-type": "application/json" },
          payload: "{no es json",
        })
      ).statusCode,
    ).toBe(400);
    await a.close();
    app = undefined;
    expect(await cola()).toEqual([]);
    expect(acciones(eventos)).not.toContain("correo.error_no_encolado");
  });
});

describe("S3 · la respuesta no cambia ni espera al correo", () => {
  it("responde lo mismo con la función encendida que apagada, y al cerrar el correo ya está en la cola", async () => {
    const apagada = await arrancar({ destino: undefined });
    const sin = await fallar(apagada.app);
    await apagada.app.close();
    app = undefined;
    expect(await cola()).toEqual([]);

    const encendida = await arrancar();
    const con = await fallar(encendida.app);
    const sinVariable = ({ date, "x-correlation-id": id, ...resto }: Record<string, unknown>) =>
      resto;
    expect(con.statusCode).toBe(sin.statusCode);
    expect(con.statusCode).toBe(500);
    // Solo cambia el identificador de la petición, que es distinto en cada una.
    const sinIdentificador = (cuerpo: string) => cuerpo.replace(/[0-9a-f-]{36}/, "<id>");
    expect(sinIdentificador(con.body)).toBe(sinIdentificador(sin.body));
    expect(sinVariable(con.headers)).toEqual(sinVariable(sin.headers));
    // Cerrar espera al trabajo en marcha: sin sondear, el correo ya está.
    await encendida.app.close();
    app = undefined;
    expect(await cola()).toHaveLength(1);
  });

  it("si la cola falla, la respuesta es la misma y se cierra sin error", async () => {
    const { app: a } = await arrancar();
    const r = await sinCola(async () => {
      const respuesta = await fallar(a);
      await a.close();
      app = undefined;
      return respuesta;
    });
    expect(r.statusCode).toBe(500);
  });
});

describe("S5 · como mucho uno por hora", () => {
  it("los errores de esa hora no avisan; el siguiente dice cuántos se silenciaron", async () => {
    const { app: a } = await arrancar();
    await fallar(a);
    await esperarCola(1);
    await fallar(a);
    ahora = new Date(ahora.getTime() + HORA - 1);
    await fallar(a);
    expect(await cola()).toHaveLength(1);
    ahora = new Date(ahora.getTime() + 1);
    await fallar(a);
    const filas = await esperarCola(2);
    await a.close();
    app = undefined;
    expect(filas).toHaveLength(2);
    expect(filas[0]?.cuerpo).not.toMatch(/otros? errores?/);
    expect(filas[1]?.cuerpo).toContain(
      "Desde el aviso anterior se han producido 2 errores inesperados más, de los que no se ha avisado.",
    );
  });

  it("con un solo error silenciado, lo dice en singular", async () => {
    const { app: a } = await arrancar();
    await fallar(a);
    await esperarCola(1);
    await fallar(a);
    ahora = new Date(ahora.getTime() + HORA);
    await fallar(a);
    const filas = await esperarCola(2);
    expect(filas[1]?.cuerpo).toContain(
      "Desde el aviso anterior se ha producido 1 error inesperado más, del que no se ha avisado.",
    );
  });

  it("errores a la vez no ponen dos correos", async () => {
    const { app: a } = await arrancar();
    const respuestas = await Promise.all([1, 2, 3, 4, 5].map(() => fallar(a)));
    expect(respuestas.map((r) => r.statusCode)).toEqual([500, 500, 500, 500, 500]);
    await a.close();
    app = undefined;
    expect(await cola()).toHaveLength(1);
  });

  it("si no se pudo encolar, el siguiente error sí avisa (solo un correo puesto abre la hora)", async () => {
    const { app: a } = await arrancar();
    await sinCola(async () => {
      await fallar(a);
      // Espera a que el intento fallido termine: no hay cola que mirar, así que se deja pasar el trabajo.
      await new Promise((r) => setTimeout(r, 500));
    });
    await fallar(a);
    const filas = await esperarCola(1);
    expect(filas).toHaveLength(1);
    // El error que no llegó a avisar no cuenta como silenciado: él mismo intentó el aviso.
    expect(filas[0]?.cuerpo).not.toMatch(/Desde el aviso anterior/);
  });
});

describe("S6 · en pruebas no se encola nada y el registro no se inunda", () => {
  it("no hay correo y el suceso se dice una sola vez por hora", async () => {
    const { app: a, eventos } = await arrancar({ correo: PRUEBAS });
    for (let i = 0; i < 4; i++) await fallar(a);
    await a.close();
    app = undefined;
    expect(await cola()).toEqual([]);
    expect(acciones(eventos).filter((x) => x === "correo.no_encolado_pruebas")).toHaveLength(1);
  });

  it("pasada la hora vuelve a decirlo", async () => {
    const { app: a, eventos } = await arrancar({ correo: PRUEBAS });
    const dichos = () => acciones(eventos).filter((x) => x === "correo.no_encolado_pruebas");
    await fallar(a);
    await vi.waitFor(() => expect(dichos()).toHaveLength(1));
    ahora = new Date(ahora.getTime() + HORA);
    // El registro lo dice un momento antes de que el trabajo de fondo termine, y lo que falla en ese hueco no avisa: se repite.
    await vi.waitFor(
      async () => {
        await fallar(a);
        expect(dichos()).toHaveLength(2);
      },
      { timeout: 5_000 },
    );
    await a.close();
    app = undefined;
    expect(dichos()).toHaveLength(2);
  });
});

describe("S7 · si no se puede encolar", () => {
  it("deja un solo suceso sin datos, con el código de la base, y responde igual", async () => {
    const { app: a, eventos, lineas } = await arrancar();
    const r = await sinCola(async () => {
      const respuesta = await fallar(a);
      await a.close();
      app = undefined;
      return respuesta;
    });
    expect(r.statusCode).toBe(500);
    const fallos = eventos().filter((e) => e.event.action === "correo.error_no_encolado");
    expect(fallos).toHaveLength(1);
    expect(fallos[0].details).toEqual({ codigo_postgres: "42P01" });
    expect(fallos[0].error).toBeUndefined();
    const registro = lineas.join("");
    for (const dato of [DESTINO, "Error inesperado en la Lanzadera", "Estimado equipo"]) {
      expect(registro, dato).not.toContain(dato);
    }
    expect(await cola()).toEqual([]);
  });
});

describe("S1 · apagada", () => {
  it("sin dirección no se encola nada ni se dice nada", async () => {
    const { app: a, eventos } = await arrancar({ destino: undefined });
    expect((await fallar(a)).statusCode).toBe(500);
    await a.close();
    app = undefined;
    expect(await cola()).toEqual([]);
    expect(acciones(eventos).filter((x) => x.startsWith("correo."))).toEqual([]);
  });
});
