import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  empezarPost,
  type Falso,
  type Puerta,
  pedir,
  servidorFalso,
} from "./ayudas.js";

const SESION: [string, string] = ["Cookie", "lanzadera_sid=una"];
const BEARER: [string, string] = ["Authorization", "Bearer un-token"];
/** Reservada para documentación: nadie contesta, ni siquiera para rechazar, como un contenedor recién parado. */
const NADIE = "192.0.2.1:8000";
const pausa = (ms: number) => new Promise((bien) => setTimeout(bien, ms));

let lanzadera: Falso;
let expedientes: Falso;
let puerta: Puerta;
beforeAll(async () => {
  lanzadera = await servidorFalso((_req, res) => {
    res.writeHead(200, { "x-lanzadera-pase": "a.b.c" }).end("web de la Lanzadera");
  });
  expedientes = await servidorFalso((_req, res) => void res.end("aplicacion"));
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    expedientes: en(expedientes),
    comunes: NADIE,
    noConformidades: NADIE,
  });
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, expedientes].map((f) => f?.cerrar()));
});

describe("una aplicación que no contesta a la conexión se da por caída enseguida", () => {
  it.each<[string, string, [string, string][]]>([
    ["para una persona", "/desarrollo/", [SESION]],
    ["en otra aplicación", "/nc/", [SESION]],
    ["al mirar su salud", "/desarrollo/api/healthz", []],
    ["para una máquina", "/desarrollo/api/x", [BEARER]],
  ])("%s", async (_caso, ruta, cabeceras) => {
    const antes = performance.now();
    const { estado } = await pedir(puerta.puerto, "GET", ruta, cabeceras);
    expect([502, 504]).toContain(estado);
    // Antes que los 3 segundos que la espera el menú de la Lanzadera.
    expect(performance.now() - antes).toBeLessThan(2_900);
  });
});

describe("una aplicación en marcha tiene su tiempo", () => {
  it("una respuesta que tarda, como un Excel grande, llega", async () => {
    expedientes.responder = (_req, res) =>
      void setTimeout(() => {
        res.write("primera parte ");
        setTimeout(() => res.end("y final"), 4_000);
      }, 4_000);
    const r = await pedir(puerta.puerto, "GET", "/expedientes/informe.xlsx", [SESION]);
    expect(r.estado).toBe(200);
    expect(r.cuerpo).toContain("y final");
  });

  it("una subida con una pausa llega entera", async () => {
    expedientes.responder = (_req, res) => void res.end("aplicacion");
    expedientes.octetos = 0;
    const envio = empezarPost(puerta.puerto, "/expedientes/api/anexos", 2_000, 1_000, [
      SESION,
      ["Connection", "close"],
    ]);
    await pausa(4_000);
    envio.seguir(1_000);
    expect(await envio.respuesta).toMatch(/^HTTP\/1\.1 200 /);
    expect(expedientes.octetos).toBe(2_000);
  });
});
