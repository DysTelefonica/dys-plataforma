import { afterAll, beforeAll, beforeEach, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  type Falso,
  type Puerta,
  pedir,
  type Recibida,
  servidorFalso,
  valores,
} from "./ayudas.js";

/** Lo que la tabla de aplicaciones dice de HPS. Lo común a todas se prueba en `puerta.test.ts`. */
const PASE = "cabecera.datos.firma";
const SESION: [string, string] = ["Cookie", "lanzadera_sid=valida"];
const BEARER: [string, string] = ["Authorization", "Bearer abc"];

let lanzadera: Falso;
let hps: Falso;
let expedientes: Falso;
let puerta: Puerta;

beforeAll(async () => {
  lanzadera = await servidorFalso((req, res) => {
    if (req.url !== "/api/interno/pase") res.end("web de la Lanzadera");
    else if (req.headers.cookie) res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
    else res.writeHead(401).end();
  });
  hps = await servidorFalso((_req, res) => res.end("hps"));
  expedientes = await servidorFalso((_req, res) => res.end("expedientes"));
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    expedientes: en(expedientes),
    hps: en(hps),
  });
});
beforeEach(() => {
  for (const f of [lanzadera, hps, expedientes]) f.recibidas.length = 0;
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, hps, expedientes].map((f) => f?.cerrar()));
});

const ir = (ruta: string, cabeceras: [string, string][] = [], metodo = "GET") =>
  pedir(puerta.puerto, metodo, ruta, cabeceras);
const unica = (f: Falso): Recibida => {
  expect(f.recibidas).toHaveLength(1);
  return f.recibidas[0] as Recibida;
};

it("con sesión recibe la ruta sin prefijo y solo el pase de la puerta, pedido para `hps`", async () => {
  const r = await ir("/hps/api/x%20y?a=%2F", [SESION, ["x-lanzadera-pase", "a.b.inventado"]]);
  expect(r).toMatchObject({ estado: 200, cuerpo: expect.stringContaining("hps") });

  const consulta = unica(lanzadera);
  expect(consulta.url).toBe("/api/interno/pase");
  expect(valores(consulta, "X-Puerta-Aplicacion")).toEqual(["hps"]);

  const recibida = unica(hps);
  expect(recibida).toMatchObject({ metodo: "GET", url: "/api/x%20y?a=%2F" });
  expect(valores(recibida, "x-lanzadera-pase")).toEqual([PASE]);
  expect(valores(recibida, "Cookie")).toEqual([]);
  expect(expedientes.recibidas).toEqual([]);
});

it("sin sesión, una llamada recibe 401 y una página va a la Lanzadera con la ruta a la que volver", async () => {
  expect((await ir("/hps/api/me")).estado).toBe(401);
  const pagina = await ir("/hps/lista?a=1", [
    ["Sec-Fetch-Mode", "navigate"],
    ["Accept", "text/html"],
  ]);
  expect(pagina.estado).toBe(302);
  expect(valores(pagina, "Location")).toEqual(["/?volver=/hps/lista?a=1"]);
  expect(hps.recibidas).toEqual([]);
});

it("su salud responde sin sesión", async () => {
  expect((await ir("/hps/api/healthz")).estado).toBe(200);
  expect(unica(hps).url).toBe("/api/healthz");
  expect(lanzadera.recibidas).toEqual([]);
});

it("no admite máquinas: un token no evita preguntar a la Lanzadera ni llega con la sesión", async () => {
  expect((await ir("/hps/api/x", [BEARER])).estado).toBe(401);
  expect((await ir("/hps/api/token", [BEARER], "POST")).estado).toBe(401);
  expect(hps.recibidas).toEqual([]);
  expect((await ir("/hps/api/x", [BEARER, SESION])).estado).toBe(200);
  expect(valores(unica(hps), "Authorization")).toEqual([]);
});

it("sin la barra final redirige, y un nombre que solo empieza igual es de la Lanzadera", async () => {
  const r = await ir("/hps?a=1", [SESION]);
  expect(r.estado).toBe(308);
  expect(valores(r, "Location")).toEqual(["/hps/?a=1"]);
  expect(lanzadera.recibidas).toEqual([]);

  for (const ruta of ["/hpsx", "/hpsx/api/x", "/hps-antigua/api/x", "/%68ps/api/x"]) {
    lanzadera.recibidas.length = 0;
    await ir(ruta, [SESION]);
    expect(unica(lanzadera).url).toBe(ruta);
  }
  expect(hps.recibidas).toEqual([]);
});

it.each(["/hps%2fapi/x", "/hps/%2e%2e/api/interno/pase", "/hps/../hps/api/x", "/hps//api/x"])(
  "%s se rechaza con 400",
  async (ruta) => {
    expect((await ir(ruta, [SESION])).estado).toBe(400);
    expect(lanzadera.recibidas).toEqual([]);
    expect(hps.recibidas).toEqual([]);
  },
);

it("con la dirección completa en la línea de petición se decide igual", async () => {
  expect((await ir("http://otro.invalid/hps/api/x?y=1")).estado).toBe(401);
  expect(hps.recibidas).toEqual([]);
  expect((await ir("http://otro.invalid/hps/api/x?y=1", [SESION])).estado).toBe(200);
  expect(unica(hps).url).toBe("/api/x?y=1");
});
