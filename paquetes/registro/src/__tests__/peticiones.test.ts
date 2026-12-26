import { randomBytes, randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { Readable } from "node:stream";
import Fastify, { type FastifyInstance, LogController } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFastifyLogger,
  createLogger,
  extractOrCreateTraceContext,
  registerObservability,
  type StructuredLogEvent,
  sinDirecciones,
} from "../index.js";

/** Lo que alguien puede escribir en una dirección: no debe quedar en ninguna línea. */
const DATO = "persona.prueba07";

let lineas: string[] = [];
let app: FastifyInstance;

beforeEach(() => {
  lineas = [];
  const salida = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    level: "DEBUG",
    stdout: salida,
    stderr: salida,
  });
  app = Fastify({
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
  });
  registerObservability(app, logger, { userFromRequest: () => ({ id: "7" }) });
});
afterEach(() => app.close());

const eventos = (accion?: string) =>
  lineas
    .map((l) => JSON.parse(l) as StructuredLogEvent)
    .filter((e) => !accion || e.event.action === accion);

describe("la dirección", () => {
  it("se registra la plantilla de la ruta, no lo que ha escrito quien llama", async () => {
    app.get("/api/personas/:id", async () => ({}));
    await app.inject(`/api/personas/${DATO}?correo=${DATO}`);
    expect(eventos().map((e) => [e.message, e.http?.request])).toEqual([
      ["GET /api/personas/:id", { method: "GET", route: "/api/personas/:id" }],
      ["GET /api/personas/:id -> 200", { method: "GET", route: "/api/personas/:id" }],
    ]);
    expect(lineas.join("")).not.toContain(DATO);
  });

  it("un fallo tampoco la escribe", async () => {
    app.get("/api/personas/:id", async () => {
      throw new Error(DATO);
    });
    await app.inject(`/api/personas/${DATO}`);
    expect(eventos("error").map((e) => e.message)).toEqual([
      "Unhandled error in GET /api/personas/:id",
    ]);
    expect(lineas.join("")).not.toContain(DATO);
  });

  it.each([
    ["que no existe", `/${DATO}`],
    ["con el servidor delante", `http://${DATO}/x`],
  ])("sin ruta (%s) no queda nada de ella", async (_caso, url) => {
    await app.inject({ method: "GET", url });
    expect(eventos("request.end")[0]?.message).toMatch(/^GET \(sin ruta\) -> 404$/);
    expect(lineas.join("")).not.toContain(DATO);
  });

  it("si Fastify avisa de que ya se había respondido, tampoco", async () => {
    app.get("/api/personas/:id", async (_request, reply) => {
      reply.raw.writeHead(200);
      return {};
    });
    await app.inject(`/api/personas/${DATO}`).catch(() => {});
    expect(eventos("app.log").map((e) => e.message)).toContain(
      "Reply was already sent in GET /api/personas/:id",
    );
    expect(lineas.join("")).not.toContain(DATO);
  });

  // Fastify la rechaza antes de llamar a nadie.
  it("mal codificada, tampoco", async () => {
    expect((await app.inject(`/${DATO}/%zz`)).statusCode).toBe(400);
    expect(lineas.join("")).not.toContain(DATO);
  });
});

describe("la correlación que llega de fuera", () => {
  const de = (cabecera: string, valor: string) =>
    extractOrCreateTraceContext({ [cabecera]: valor });
  const CAMPOS = [
    ["x-correlation-id", "correlation_id"],
    ["x-request-id", "correlation_id"],
    ["x-trace-id", "trace_id"],
  ] as const;

  it.each(CAMPOS)("%s se conserva si es un UUID o 32 cifras hexadecimales", (cabecera, campo) => {
    for (const valor of [randomUUID(), randomUUID().toUpperCase(), randomBytes(16).toString("hex")])
      expect(de(cabecera, valor)[campo]).toBe(valor);
  });

  it.each(CAMPOS)("%s se cambia por uno nuevo si es otra cosa", (cabecera, campo) => {
    for (const valor of [DATO, "12345678Z", `${randomUUID()} `.repeat(2), `${randomUUID()}x`, ""]) {
      expect(de(cabecera, valor)[campo]).toMatch(/^[0-9a-f-]{32,36}$/);
      expect(de(cabecera, valor)[campo]).not.toBe(valor);
    }
  });
});

describe("envíos cortados", () => {
  const escuchar = async () => {
    await app.listen({ port: 0, host: "127.0.0.1" });
    return (app.server.address() as AddressInfo).port;
  };
  /** Una descarga que no termina nunca. */
  const sinFin = () =>
    new Readable({
      read() {
        setTimeout(() => this.push("x".repeat(1000)), 5);
      },
    });
  const alFinal = () => vi.waitFor(() => expect(eventos("request.end")).toHaveLength(1));

  it("una descarga que falla a medias deja el error y el final de la petición", async () => {
    app.get("/api/libros/:id", (_request, reply) =>
      reply.send(
        Readable.from(
          (async function* () {
            yield "primer trozo";
            await new Promise((seguir) => setTimeout(seguir, 50));
            throw Object.assign(new Error(DATO), { code: "EIO" });
          })(),
        ),
      ),
    );
    const port = await escuchar();
    await expect(
      fetch(`http://127.0.0.1:${port}/api/libros/${DATO}`).then((r) => r.text()),
    ).rejects.toThrow();
    await alFinal();
    expect(eventos("error")).toEqual([
      expect.objectContaining({
        message: "Response cut short in GET /api/libros/:id",
        user: { id: "7" },
        error: expect.objectContaining({ code: "EIO" }),
      }),
    ]);
    const [fin] = eventos("request.end");
    expect(fin).toMatchObject({
      message: "GET /api/libros/:id -> cut short",
      log: { level: "ERROR" },
      event: { outcome: "failure", code: "http.response.cut" },
      user: { id: "7" },
      http: { response: { status_code: 200 } },
    });
    // Las tres líneas son de la misma petición.
    expect(new Set(eventos().flatMap((e) => (e.http ? [e.correlation.id] : []))).size).toBe(1);
    expect(lineas.join("")).not.toContain(DATO);
  });

  it("si quien llama se va a mitad de la descarga, queda el final, pero no como error", async () => {
    app.get("/api/libros/:id", (_request, reply) => reply.send(sinFin()));
    const port = await escuchar();
    await new Promise<void>((hecho) => {
      const s = connect(port, "127.0.0.1", () =>
        s.write("GET /api/libros/1 HTTP/1.1\r\nHost: x\r\n\r\n"),
      );
      s.once("data", () => {
        s.destroy();
        hecho();
      });
    });
    await alFinal();
    expect(eventos("request.end")[0]).toMatchObject({
      log: { level: "INFO" },
      event: { outcome: "failure", code: "http.response.cut" },
    });
    expect(eventos().filter((e) => e.log.level === "ERROR")).toEqual([]);
  });

  it("si se va antes de la respuesta, queda el final sin un estado que no se ha enviado", async () => {
    let entra = () => {};
    const dentro = new Promise<void>((r) => {
      entra = r;
    });
    let sigue = () => {};
    app.get("/api/lento", async () => {
      entra();
      await new Promise<void>((r) => {
        sigue = r;
      });
      return {};
    });
    const port = await escuchar();
    const s = connect(port, "127.0.0.1", () =>
      s.write("GET /api/lento HTTP/1.1\r\nHost: x\r\n\r\n"),
    );
    await dentro;
    s.destroy();
    await alFinal();
    sigue();
    await new Promise((r) => setTimeout(r, 50));
    expect(eventos("request.end")).toHaveLength(1);
    expect(eventos("request.end")[0]?.http?.response).toBeUndefined();
  });

  it.each<[string, (raw: ServerResponse) => void]>([
    ["avisa de un error y se cierra", (raw) => raw.destroy(new Error(DATO))],
    [
      "avisa de un error y se cierra más tarde",
      (raw) => {
        raw.emit("error", new Error(DATO));
        setTimeout(() => raw.destroy(), 20);
      },
    ],
  ])(
    "si la respuesta %s sin terminar, queda un solo final, y es un corte",
    async (_caso, romper) => {
      app.get("/api/libros/:id", (_request, reply) => {
        setTimeout(() => romper(reply.raw), 30);
        return reply.send(sinFin());
      });
      const port = await escuchar();
      await expect(
        fetch(`http://127.0.0.1:${port}/api/libros/1`).then((r) => r.text()),
      ).rejects.toThrow();
      await new Promise((r) => setTimeout(r, 100));
      expect(eventos("request.end").map((e) => [e.message, e.log.level])).toEqual([
        ["GET /api/libros/:id -> cut short", "ERROR"],
      ]);
      expect(eventos("error")).toHaveLength(1);
      expect(lineas.join("")).not.toContain(DATO);
    },
  );

  it("una descarga completa deja un solo final, con su estado", async () => {
    app.get("/api/libros/:id", (_request, reply) => reply.send(Readable.from(["a", "b"])));
    const port = await escuchar();
    expect(await (await fetch(`http://127.0.0.1:${port}/api/libros/1`)).text()).toBe("ab");
    await new Promise((r) => setTimeout(r, 50));
    expect(eventos("request.end").map((e) => e.message)).toEqual(["GET /api/libros/:id -> 200"]);
    expect(eventos("error")).toEqual([]);
  });
});
