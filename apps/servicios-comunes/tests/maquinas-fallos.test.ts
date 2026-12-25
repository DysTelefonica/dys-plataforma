import { afterEach, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { OpcionesMaquinas } from "../src/server/maquinas.js";
import { entorno } from "./ayudas.js";
import { LIMITES_HOLGADOS, SECRETO_JWT } from "./maquinas-ayudas.js";

/* Lo que pasa cuando falla algo que no es culpa del cliente. Ninguna de estas pruebas llega a una base de datos. */

let app: Awaited<ReturnType<typeof buildApp>> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const abrir = async (maquinas: OpcionesMaquinas, encendida = true) => {
  app = await buildApp(
    loadConfig(
      entorno({
        // El puerto 1 no lo escucha nadie.
        DATABASE_URL: "postgres://persona_prueba@127.0.0.1:1/base",
        ...(encendida && { DESARROLLO_JWT_SECRET: SECRETO_JWT }),
      }),
    ),
    { maquinas },
  );
  return app;
};

it("si falla la base, el intento no gasta cuota de fallos, pero sí la de trabajo", async () => {
  const servidor = await abrir({
    limites: {
      ...LIMITES_HOLGADOS,
      ip: { max: 2, ventanaMs: 60_000 },
      cliente: { max: 2, ventanaMs: 60_000 },
      trabajoIp: { max: 5, ventanaMs: 60_000 },
    },
  });
  const estados: number[] = [];
  for (let i = 0; i < 6; i++) {
    const res = await servidor.inject({
      method: "POST",
      url: "/api/token",
      payload: { client_id: "ia-lector", client_secret: "secreto-de-ejemplo" },
    });
    estados.push(res.statusCode);
  }
  expect(estados).toEqual([500, 500, 500, 500, 500, 429]);
});

it("si no se puede crear el hash de relleno, el servicio no arranca con la entrada encendida", async () => {
  const cifrar = () => Promise.reject(new Error("argon2 no disponible"));
  await expect(abrir({ cifrar })).rejects.toThrow("argon2 no disponible");
  // Apagada no lo necesita: arranca igual.
  const servidor = await abrir({ cifrar }, false);
  expect((await servidor.inject({ url: "/api/healthz" })).statusCode).toBe(200);
});
