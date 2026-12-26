import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance, LogController } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFastifyLogger,
  createKyselyLogHandler,
  createLogger,
  registerObservability,
  type StructuredLogEvent,
  type StructuredLogger,
} from "../index.js";

const NOMBRE = "Persona Prueba07";

/** Lo que se escribe de verdad en la salida del proceso. */
let salida = "";
let logger: StructuredLogger;

beforeEach(() => {
  salida = "";
  const anotar = (trozo: unknown) => {
    salida += String(trozo);
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(anotar);
  vi.spyOn(process.stderr, "write").mockImplementation(anotar);
  logger = createLogger({ serviceName: "prueba", environment: "test", level: "DEBUG" });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const eventos = () =>
  salida
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l) as StructuredLogEvent);
const ultimo = () => eventos().at(-1) as StructuredLogEvent;

/** Un error con los campos que pone `pg`: los que llevan valores y los que solo nombran el esquema. */
const errorPg = (extra: object = {}) =>
  Object.assign(
    new Error(
      `duplicate key value\n    at ${NOMBRE}\nFailing row: ${NOMBRE}`,
      "cause" in extra ? { cause: extra.cause } : undefined,
    ),
    {
      name: "error",
      code: "23505",
      detail: `Key (nombre)=(${NOMBRE}) already exists.`,
      where: `COPY tareas, line 1: "${NOMBRE}"`,
      query: `insert into tareas values ('${NOMBRE}')`,
      parameters: [NOMBRE],
      table: "tareas",
      column: "nombre",
      constraint: "tareas_nombre_key",
    },
  );

describe("un error se registra sin su mensaje ni sus valores", () => {
  it("deja el tipo, el código, lo que nombra el esquema y la pila", () => {
    logger.error("tarea.crear", "No se pudo crear la tarea", errorPg());
    expect(salida).not.toContain(NOMBRE);
    const { message, error } = ultimo();
    expect(message).toBe("No se pudo crear la tarea");
    expect(error).toEqual({
      type: "error",
      code: "23505",
      table: "tareas",
      column: "nombre",
      constraint: "tareas_nombre_key",
      stack_trace: expect.stringMatching(/^ {4}at .*errores\.test\.ts:\d+:\d+/),
    });
  });

  it("quita el mensaje de la pila aunque imite una línea de la pila", () => {
    const err = new Error(`x\n    at ${NOMBRE} (/app/a.js:1:2)`);
    logger.error("a", "Fallo", err);
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo().error?.stack_trace).toContain("errores.test.ts");
  });

  it("y aunque el mensaje cambie después de crear el error", () => {
    const err = new Error(`${NOMBRE}\nsegunda línea de ${NOMBRE}`);
    void err.stack; // V8 la escribe al leerla por primera vez.
    err.message = "otro";
    logger.error("a", "Fallo", err);
    expect(salida).not.toContain(NOMBRE);
  });

  it("lo mismo con cause y con los errores agregados", () => {
    const agregado = new AggregateError([errorPg(), errorPg()], NOMBRE, { cause: errorPg() });
    logger.error("a", "Fallo", errorPg({ cause: agregado }));
    expect(salida).not.toContain(NOMBRE);
    const causa = ultimo().error?.cause;
    expect(causa).toMatchObject({ type: "AggregateError", cause: { code: "23505" } });
    expect(causa?.errors).toHaveLength(2);
  });

  it("una causa que se contiene a sí misma no se queda en bucle", () => {
    const err = new Error(NOMBRE);
    err.cause = err;
    logger.error("a", "Fallo", err);
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo().error?.type).toBe("Error");
  });

  it("lo lanzado que no es un Error solo deja su tipo", () => {
    logger.error("a", "Fallo", NOMBRE);
    logger.error("a", "Fallo", { detail: NOMBRE });
    expect(salida).not.toContain(NOMBRE);
    expect(eventos().map((e) => e.error)).toEqual([{ type: "string" }, { type: "object" }]);
  });

  it("un error dentro de details recibe el mismo trato", () => {
    logger.info("a", "Aviso", { details: { fallo: errorPg(), lista: [errorPg()] } });
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo().details).toMatchObject({
      fallo: { code: "23505" },
      lista: [{ code: "23505" }],
    });
  });

  it("una consulta fallida de Kysely tampoco lo escribe", () => {
    createKyselyLogHandler(logger)({
      level: "error",
      error: errorPg(),
      queryDurationMillis: 1,
      query: { sql: "insert into tareas values ($1)", parameters: [NOMBRE] },
    } as never);
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo().error?.code).toBe("23505");
  });

  it.each([
    ["ECONNREFUSED", "connect ECONNREFUSED 10.0.0.1:5432"],
    ["28P01", 'password authentication failed for user "usuario"'],
  ])("un fallo de arranque se entiende por su texto fijo y el código %s", (code, mensaje) => {
    logger.fatal(
      "service.start",
      "Failed to start server",
      Object.assign(new Error(mensaje), { code }),
    );
    expect(ultimo()).toMatchObject({ message: "Failed to start server", error: { code } });
    expect(salida).not.toContain(mensaje);
  });
});

describe("el logger de Fastify", () => {
  it.each([
    ["(error)", (l: ReturnType<typeof createFastifyLogger>) => l.error(errorPg())],
    [
      "({ err }, su mensaje)",
      (l: ReturnType<typeof createFastifyLogger>) => {
        const err = errorPg();
        l.error({ err }, err.message);
      },
    ],
  ])("con %s escribe un texto fijo", (_forma, registrar) => {
    registrar(createFastifyLogger(logger));
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo()).toMatchObject({ message: "Unhandled error", error: { code: "23505" } });
  });

  it("con ({ err }, mensaje) conserva el texto de la aplicación", () => {
    createFastifyLogger(logger).error({ err: errorPg(), tarea: 7 }, "No se pudo avisar");
    expect(salida).not.toContain(NOMBRE);
    expect(ultimo()).toMatchObject({ message: "No se pudo avisar", details: { tarea: 7 } });
  });
});

/** Una espera que se da por hecha desde fuera. */
const aviso = () => {
  let dar = () => {};
  const espera = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { espera, dar: () => dar() };
};

describe("errores de una petición", () => {
  class Rechazo extends Error {
    constructor(readonly estado: number) {
      super(NOMBRE);
    }
  }
  let app: FastifyInstance;
  afterEach(() => app.close());

  const abrir = (conManejador: boolean) => {
    // Como las aplicaciones: sin las líneas de Fastify por petición, que ya escribe `registerObservability`.
    app = Fastify({
      loggerInstance: createFastifyLogger(logger),
      logController: new LogController({ disableRequestLogging: true }),
    });
    registerObservability(app, logger);
    if (conManejador) {
      app.setErrorHandler((error, _request, reply) =>
        error instanceof Rechazo
          ? reply.code(error.estado).send({ error: "No se puede." })
          : reply.code(500).send({ error: "Error interno." }),
      );
    }
    app.post<{ Params: { estado: string } }>("/x/:estado", async (request) => {
      const estado = Number(request.params.estado);
      throw estado === 500 ? errorPg() : new Rechazo(estado);
    });
  };
  const pedir = (estado: number) =>
    app.inject({ method: "POST", url: `/x/${estado}`, payload: { nombre: NOMBRE } });
  const deError = () =>
    eventos().filter((e) => e.log.level === "ERROR" && e.event.action === "error");

  it.each([403, 404, 409, 422])("un rechazo previsto (%i) no es un ERROR", async (estado) => {
    abrir(true);
    expect((await pedir(estado)).statusCode).toBe(estado);
    expect(eventos().filter((e) => e.log.level === "ERROR")).toEqual([]);
    expect(ultimo()).toMatchObject({
      log: { level: "WARN" },
      event: { action: "request.end" },
      http: { response: { status_code: estado } },
    });
    expect(salida).not.toContain(NOMBRE);
  });

  it.each([true, false])("un fallo sí lo es, sin sus valores (manejador propio: %s)", async (m) => {
    abrir(m);
    expect((await pedir(500)).statusCode).toBe(500);
    expect(deError()).toEqual([
      expect.objectContaining({
        message: "Unhandled error in POST /x/:estado",
        error: expect.objectContaining({ code: "23505" }),
      }),
    ]);
    expect(salida).not.toContain(NOMBRE);
  });

  it.each([true, false])(
    "queda una sola línea aunque el cliente se vaya antes (se va: %s)",
    async (seVa) => {
      app = Fastify({ logController: new LogController({ disableRequestLogging: true }) });
      registerObservability(app, logger);
      app.setErrorHandler((_error, _request, reply) =>
        reply.code(500).send({ error: "Error interno." }),
      );
      const llega = aviso();
      const cerrada = aviso();
      const fallado = aviso();
      app.get("/lento", async (request) => {
        request.raw.socket.once("close", () => cerrada.dar());
        llega.dar();
        if (seVa) await cerrada.espera;
        setTimeout(() => fallado.dar(), 100);
        throw errorPg();
      });
      await app.listen({ port: 0, host: "127.0.0.1" });
      const { port } = app.server.address() as AddressInfo;
      const corte = new AbortController();
      const respuesta = fetch(`http://127.0.0.1:${port}/lento`, { signal: corte.signal }).then(
        (r) => r.status,
        () => "cortada",
      );
      await llega.espera;
      if (seVa) corte.abort();
      expect(await respuesta).toBe(seVa ? "cortada" : 500);
      await fallado.espera;
      expect(deError()).toHaveLength(1);
      expect(deError()[0]?.error?.code).toBe("23505");
      expect(salida).not.toContain(NOMBRE);
    },
  );

  it("un fallo posterior en onSend no lo repite", async () => {
    abrir(true);
    let veces = 0;
    app.addHook("onSend", async () => {
      veces += 1;
      if (veces === 1) throw new Error("otro fallo");
    });
    app.get("/y", async () => {
      throw errorPg();
    });
    expect((await app.inject({ method: "GET", url: "/y" })).statusCode).toBe(500);
    expect(veces).toBeGreaterThan(1);
    expect(deError().filter((e) => e.error?.code === "23505")).toHaveLength(1);
  });
});
