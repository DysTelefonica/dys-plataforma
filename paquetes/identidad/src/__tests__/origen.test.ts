import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { exigirMismoOrigen } from "../origen.js";

const HOST = "plataforma.invalid";
const RECHAZO = { error: "Petición rechazada: viene de otro sitio." };

async function pedir(
  metodo: "GET" | "POST" | "PUT" | "DELETE",
  cabeceras: Record<string, string>,
  trustProxy = false,
) {
  const app = Fastify({ trustProxy });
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
    ["Origin igual por http, sin saber el esquema de fuera", { origin: `http://${HOST}` }],
    ["Origin con el puerto por defecto", { origin: `https://${HOST}:443` }],
    ["Origin con el host en mayúsculas", { origin: `https://${HOST.toUpperCase()}` }],
    ["Host en mayúsculas", { host: HOST.toUpperCase(), origin: `https://${HOST}` }],
    ["puerto explícito en ambos", { host: `${HOST}:8443`, origin: `https://${HOST}:8443` }],
  ])("%s: pasa", async (_caso, cabeceras) => {
    expect((await pedir("POST", cabeceras)).estado).toBe(200);
  });

  it("las lecturas no se comprueban", async () => {
    expect((await pedir("GET", { "sec-fetch-site": "cross-site" })).estado).toBe(200);
  });

  describe("esquema de la petición", () => {
    const http = `http://${HOST}`;
    const https = `https://${HOST}`;

    it.each([
      ["con trustProxy y X-Forwarded-Proto https", true, "https"],
      ["sin trustProxy y X-Forwarded-Proto https", false, "https"],
      ["X-Forwarded-Proto https con más valores", false, "https, http"],
      ["X-Forwarded-Proto https en mayúsculas", false, "HTTPS"],
    ])("%s: un Origin http se rechaza", async (_caso, trustProxy, proto) => {
      expect(await pedir("POST", { origin: http, "x-forwarded-proto": proto }, trustProxy)).toEqual(
        {
          estado: 403,
          cuerpo: RECHAZO,
          llegadas: 0,
        },
      );
    });

    it.each([
      ["con trustProxy y X-Forwarded-Proto https", true],
      ["sin trustProxy y X-Forwarded-Proto https", false],
    ])("%s: un Origin https pasa", async (_caso, trustProxy) => {
      expect(
        (await pedir("POST", { origin: https, "x-forwarded-proto": "https" }, trustProxy)).estado,
      ).toBe(200);
    });

    it.each([
      ["con trustProxy y X-Forwarded-Proto http", true, "http"],
      ["sin trustProxy y X-Forwarded-Proto http", false, "http"],
      ["con trustProxy y sin X-Forwarded-Proto", true, undefined],
      ["sin trustProxy y sin X-Forwarded-Proto", false, undefined],
    ])("%s: Origin http y https pasan", async (_caso, trustProxy, proto) => {
      const extra: Record<string, string> =
        proto === undefined ? {} : { "x-forwarded-proto": proto };
      for (const origin of [http, https]) {
        expect((await pedir("POST", { origin, ...extra }, trustProxy)).estado).toBe(200);
      }
    });

    it("con https, el puerto por defecto de http no vale como https", async () => {
      expect(
        (await pedir("POST", { origin: `http://${HOST}:80`, "x-forwarded-proto": "https" })).estado,
      ).toBe(403);
    });

    it("con https, Origin opaco o mal formado sigue rechazado", async () => {
      for (const origin of ["null", "::", ""]) {
        expect((await pedir("POST", { origin, "x-forwarded-proto": "https" })).estado).toBe(403);
      }
    });

    it("un esquema que no es web no pasa aunque el host coincida", async () => {
      expect((await pedir("POST", { origin: `ftp://${HOST}` })).estado).toBe(403);
    });

    it("Sec-Fetch-Site same-origin manda sobre el esquema", async () => {
      expect(
        (await pedir("POST", { "sec-fetch-site": "same-origin", "x-forwarded-proto": "https" }))
          .estado,
      ).toBe(200);
    });
  });
});
