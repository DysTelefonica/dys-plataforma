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

const VALOR = "Persona Prueba99";
const INTERNO = { error: "Se ha producido un error interno." };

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

  it.each([["una lectura del tablero", { method: "GET", url: "/api/tareas" }]] as const)(
    "%s: 500 con texto fijo, sin nada del error original",
    async (_c, p) => {
      const app = await buildApp(loadConfig(entorno()), {
        db: baseQueFalla(),
      });
      cerrar = () => app.close();
      const res = await app.inject(p);
      expect([res.statusCode, res.json()]).toEqual([500, INTERNO]);
      expect(res.body).not.toContain(VALOR);
    },
  );

  it("un cuerpo que no es JSON sigue siendo un 400", async () => {
    const app = await buildApp(loadConfig(entorno()), {
      db: baseQueFalla(),
    });
    cerrar = () => app.close();
    const res = await app.inject({
      method: "POST",
      url: "/api/tareas",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      payload: "{",
    });
    expect(res.statusCode).toBe(400);
  });
});
