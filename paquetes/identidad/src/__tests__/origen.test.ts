import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { exigirMismoOrigen } from "../origen.js";

const HOST = "plataforma.invalid";
const RECHAZO = { error: "Petición rechazada: viene de otro sitio." };

async function pedir(metodo: "GET" | "POST" | "PUT" | "DELETE", cabeceras: Record<string, string>) {
  const app = Fastify();
  let llegadas = 0;
  app.addHook("onRequest", exigirMismoOrigen);
  app.all("/api/x", async () => {
    llegadas += 1;
    return { ok: true };
  });
  const res = await app.inject({
    method: metodo,
    url: "/api/x",
    headers: { host: HOST, ...cabeceras },
  });
  await app.close();
  return { estado: res.statusCode, cuerpo: res.json(), llegadas };
}

describe("origen de las escrituras", () => {
  it.each([
    ["Sec-Fetch-Site de otro sitio", { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site de un subdominio", { "sec-fetch-site": "same-site" }],
    [
      "Sec-Fetch-Site de otro sitio aunque Origin coincida",
      { "sec-fetch-site": "cross-site", origin: `https://${HOST}` },
    ],
    ["Origin de otro dominio", { origin: "https://otro.invalid" }],
    ["Origin que empieza igual", { origin: `https://${HOST}.otro.invalid` }],
    ["Origin con otro puerto", { origin: `https://${HOST}:8443` }],
    ["Origin opaco", { origin: "null" }],
    ["Origin que no es una dirección", { origin: "::" }],
    ["sin ninguna de las dos cabeceras", {}],
  ])("%s: 403 y no llega a la ruta", async (_caso, cabeceras) => {
    for (const metodo of ["POST", "PUT", "DELETE"] as const) {
      expect(await pedir(metodo, cabeceras)).toEqual({ estado: 403, cuerpo: RECHAZO, llegadas: 0 });
    }
  });

  it.each([
    ["mismo origen según el navegador", { "sec-fetch-site": "same-origin" }],
    ["Origin igual al host", { origin: `https://${HOST}` }],
    ["Origin igual por http", { origin: `http://${HOST}` }],
  ])("%s: pasa", async (_caso, cabeceras) => {
    expect((await pedir("POST", cabeceras)).estado).toBe(200);
  });

  it("las lecturas no se comprueban", async () => {
    expect((await pedir("GET", { "sec-fetch-site": "cross-site" })).estado).toBe(200);
  });
});
