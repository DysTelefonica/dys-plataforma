import { createLogger } from "@dys/registro";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import { entorno } from "./ayudas.js";
import { SECRETO_JWT } from "./maquinas-ayudas.js";

const VALOR = "Persona Prueba99";
const INTERNO = {
  error: expect.stringMatching(/^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/),
};

/** Una base que falla como PostgreSQL: con un valor de la petición dentro del mensaje. */
function baseQueFalla() {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () =>
        new (class extends DummyDriver {
          override async acquireConnection(): Promise<never> {
            throw Object.assign(new Error(`invalid input syntax for type integer: "${VALOR}"`), {
              code: "22P02",
              detail: VALOR,
            });
          }
        })(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

describe("errores internos", () => {
  let cerrar: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await cerrar?.();
    cerrar = undefined;
  });

  it.each([
    ["una lectura del tablero", { method: "GET", url: "/api/tareas" }],
    [
      "el token, fuera del tablero",
      {
        method: "POST",
        url: "/api/token",
        payload: { client_id: "ia-prueba", client_secret: "secreto-de-prueba" },
      },
    ],
  ] as const)("%s: 500 con texto fijo, sin nada del error original", async (_c, p) => {
    const app = await buildApp(loadConfig(entorno({ DESARROLLO_JWT_SECRET: SECRETO_JWT })), {
      db: baseQueFalla(),
    });
    cerrar = () => app.close();
    const res = await app.inject(p);
    expect([res.statusCode, res.json()]).toEqual([500, INTERNO]);
    expect(res.body).not.toContain(VALOR);
  });

  it("el 500 lleva el identificador de la petición que el registro anota con el error completo", async () => {
    const lineas: string[] = [];
    const salida = { write: (linea: string) => void lineas.push(linea) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: salida,
      stderr: salida,
    });
    const app = await buildApp(loadConfig(entorno({ DESARROLLO_JWT_SECRET: SECRETO_JWT })), {
      db: baseQueFalla(),
      logger,
    });
    cerrar = () => app.close();
    const res = await app.inject({ method: "GET", url: "/api/tareas" });
    const [linea, ...otras] = lineas
      .map((l) => JSON.parse(l))
      .filter((l) => l.event.action === "error");
    expect(otras).toEqual([]);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: `Se ha producido un error interno. Identificador: ${linea.request.id}`,
    });
    expect(linea).toMatchObject({ error: { type: "Error", code: "22P02" } });
  });

  it.each([
    ["/api/tareas", { "sec-fetch-site": "same-origin" }],
    ["/api/token", {}],
  ])("un cuerpo que no es JSON sigue siendo un 400 en %s", async (url, cabeceras) => {
    const app = await buildApp(loadConfig(entorno({ DESARROLLO_JWT_SECRET: SECRETO_JWT })), {
      db: baseQueFalla(),
    });
    cerrar = () => app.close();
    const res = await app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", ...cabeceras },
      payload: "{",
    });
    expect(res.statusCode).toBe(400);
  });
});
