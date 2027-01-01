import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  type Falso,
  type Puerta,
  pedir,
  servidorFalso,
  valores,
} from "./ayudas.js";

/* Lo que ve quien llama cuando la Lanzadera o una aplicación no contestan: una página o un JSON, nunca la de nginx. */

type Cabeceras = [string, string][];
const SESION: [string, string] = ["Cookie", "lanzadera_sid=una"];
const NAVEGADOR: Cabeceras = [
  ["Sec-Fetch-Mode", "navigate"],
  ["Accept", "text/html,*/*;q=0.8"],
];
const PERSONAL: [string, string] = ["Authorization", `Bearer dys_${"a".repeat(43)}`];
const MAQUINA: [string, string] = ["Authorization", "Bearer un-token"];

const PAGINA =
  '<!doctype html><html lang="es"><title>No disponible</title><h1>No está disponible en este momento</h1>' +
  "<p>Puede que se esté actualizando. Vuelva a intentarlo en unos minutos.</p>" +
  '<p><a href="">Reintentar</a></p></html>';
const ERROR =
  "No está disponible en este momento. Puede que se esté actualizando. Vuelva a intentarlo en unos minutos.";
const JSON_503 = '{"error":"La Lanzadera no responde. Inténtelo de nuevo en unos minutos."}';

let lanzadera: Falso;
let comunes: Falso;
let puerta: Puerta;

const lanzaderaNormal: Falso["responder"] = (req, res) => {
  if (req.url !== "/api/interno/pase") return void req.socket.destroy();
  res.writeHead(204, { "x-lanzadera-pase": "a.b.c", "x-puerta-token": "1" }).end();
};
const corta: Falso["responder"] = (req) => void req.socket.destroy();

beforeAll(async () => {
  lanzadera = await servidorFalso(lanzaderaNormal);
  comunes = await servidorFalso(corta);
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    comunes: en(comunes),
    // Una dirección reservada para documentación: nadie contesta.
    expedientes: "192.0.2.1:8000",
  });
});
beforeEach(() => {
  lanzadera.responder = lanzaderaNormal;
  comunes.responder = corta;
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, comunes].map((f) => f?.cerrar()));
});

/** Pide y comprueba todo lo que se ve: estado, tipo, cuerpo exacto, cabeceras y motivo en el registro. */
async function comprobar(
  [metodo, ruta, cabeceras]: [string, string, Cabeceras],
  esperado: { estado: number; cuerpo: string; motivo: string },
) {
  const correlacion = randomUUID();
  const r = await pedir(puerta.puerto, metodo, ruta, [
    ...cabeceras,
    ["X-Correlation-ID", correlacion],
  ]);
  const tipo = esperado.cuerpo === PAGINA ? "text/html" : "application/json";
  expect(r).toMatchObject({ estado: esperado.estado, cuerpo: esperado.cuerpo });
  expect(valores(r, "Content-Type")).toEqual([`${tipo}; charset=utf-8`]);
  expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
  expect(valores(r, "X-Content-Type-Options")).toEqual(["nosniff"]);
  expect(valores(r, "X-Frame-Options")).toEqual(["DENY"]);
  expect(valores(r, "Referrer-Policy")).toEqual(["strict-origin-when-cross-origin"]);
  expect(valores(r, "Content-Security-Policy")[0]).toContain("script-src 'self'");
  expect(valores(r, "Server")).toEqual(["nginx"]);
  const linea = () =>
    puerta
      .registros()
      .split("\n")
      .find((l) => l.includes(correlacion)) ?? "{}";
  await expect
    .poll(() => JSON.parse(linea()))
    .toMatchObject({ status: esperado.estado, reason: esperado.motivo });
}

const CAIDAS: [string, string, number, string][] = [
  ["la aplicación corta", "/desarrollo/tareas?q=1", 502, "aplicacion_caida"],
  ["la aplicación no contesta", "/expedientes/tareas?q=1", 504, "aplicacion_caida"],
  ["la Lanzadera corta", "/personas?q=1", 502, "lanzadera_caida"],
];

it.each(CAIDAS)("S1: %s: una navegación recibe la página", async (_que, ruta, estado, motivo) => {
  await comprobar(["GET", ruta, [SESION, ...NAVEGADOR]], { estado, cuerpo: PAGINA, motivo });
});

describe("S2: lo que no es una navegación recibe JSON", () => {
  it.each(CAIDAS)("%s", async (_que, ruta, estado, motivo) => {
    const cuerpo = JSON.stringify({ error: ERROR });
    await comprobar(["GET", ruta, [SESION]], { estado, cuerpo, motivo });
    await comprobar(["POST", ruta, [SESION, ...NAVEGADOR]], { estado, cuerpo, motivo });
  });

  it.each([
    ["una aplicación", "/desarrollo/api/x", 502, "aplicacion_caida"],
    ["otra que no contesta", "/expedientes/tareas", 504, "aplicacion_caida"],
    ["la Lanzadera", "/api/token/yo", 502, "lanzadera_caida"],
  ])(
    "con un token personal, con su código, aunque pida HTML: %s",
    async (_q, ruta, estado, motivo) => {
      const cuerpo = JSON.stringify({ codigo: motivo, error: ERROR });
      await comprobar(["GET", ruta, [PERSONAL, ...NAVEGADOR]], { estado, cuerpo, motivo });
    },
  );

  it("con un token de máquina, aunque pida HTML", async () => {
    const esperado = { cuerpo: JSON.stringify({ error: ERROR }), motivo: "aplicacion_caida" };
    await comprobar(["GET", "/desarrollo/api/x", [MAQUINA, ...NAVEGADOR]], {
      estado: 502,
      ...esperado,
    });
  });
});

it("S3: si falla la consulta del pase, 503: la página a una navegación y el JSON de siempre a lo demás", async () => {
  lanzadera.responder = (_req, res) => void res.writeHead(500).end("detalle interno");
  const esperado = { estado: 503, motivo: "lanzadera_caida" };
  const ruta = "/desarrollo/tareas?q=1";
  await comprobar(["GET", ruta, [SESION, ...NAVEGADOR]], { ...esperado, cuerpo: PAGINA });
  for (const cabeceras of [[SESION], [PERSONAL, ...NAVEGADOR], [SESION, MAQUINA, ...NAVEGADOR]]) {
    await comprobar(["GET", ruta, cabeceras as Cabeceras], { ...esperado, cuerpo: JSON_503 });
  }
});

describe("S4", () => {
  it.each([502, 503, 504])(
    "un %i de la aplicación o de la Lanzadera llega intacto",
    async (estado) => {
      const propio: Falso["responder"] = (_req, res) =>
        void res.writeHead(estado, { "Content-Type": "text/plain" }).end("error propio");
      comunes.responder = propio;
      lanzadera.responder = (req, res) =>
        (req.url === "/api/interno/pase" ? lanzaderaNormal : propio)(req, res);
      for (const ruta of ["/desarrollo/tareas", "/personas"]) {
        const r = await pedir(puerta.puerto, "GET", ruta, [SESION, ...NAVEGADOR]);
        expect(r.estado).toBe(estado);
        expect(r.cuerpo).toContain("error propio");
        expect(valores(r, "Content-Type")).toEqual(["text/plain"]);
      }
    },
  );

  it.each([
    ["un fichero estático", "/desarrollo/assets/a.js", [SESION, ["Sec-Fetch-Mode", "no-cors"]]],
    ["una descarga sin sesión", "/desarrollo/descargas/dys/dys.zip", []],
  ] as [string, string, Cabeceras][])("%s no recibe la página", async (_que, ruta, cabeceras) => {
    await comprobar(["GET", ruta, [...cabeceras, ["Accept", "*/*"]]], {
      estado: 502,
      cuerpo: JSON.stringify({ error: ERROR }),
      motivo: "aplicacion_caida",
    });
  });
});
