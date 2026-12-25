import { expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { entorno } from "./ayudas.js";

const RECHAZO = { error: "Petición rechazada: viene de otro sitio." };

it("la aplicación comprueba el origen de las escrituras antes que cualquier ruta y sin crear cookies", async () => {
  const app = await buildApp(loadConfig(entorno()));
  const ajena = await app.inject({
    method: "POST",
    url: "/api/cualquiera",
    headers: { origin: "https://otro.invalid" },
  });
  expect([ajena.statusCode, ajena.json()]).toEqual([403, RECHAZO]);
  const salud = await app.inject({ method: "GET", url: "/api/healthz" });
  expect(salud.statusCode).toBe(200);
  expect(ajena.headers["set-cookie"]).toBeUndefined();
  expect(salud.headers["set-cookie"]).toBeUndefined();
  await app.close();
});
