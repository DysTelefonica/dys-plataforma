import { afterEach, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  arranqueFallido,
  type Falso,
  type Puerta,
  pedir,
  servidorFalso,
} from "./ayudas.js";

let puerta: Puerta | undefined;
let lanzadera: Falso | undefined;
afterEach(async () => {
  puerta?.parar();
  await lanzadera?.cerrar();
  puerta = undefined;
  lanzadera = undefined;
});

it("sin una aplicación que todavía no existe, la Lanzadera se sirve igual", async () => {
  lanzadera = await servidorFalso((_req, res) => {
    res.setHeader("x-lanzadera-pase", "a.b.c");
    res.end("web de la Lanzadera");
  });
  puerta = await arrancarPuerta({
    lanzadera: `${inject("anfitrion")}:${lanzadera.puerto}`,
    comunes: "no-existe:8000",
  });
  expect((await pedir(puerta.puerto, "GET", "/")).cuerpo).toContain("web de la Lanzadera");
  expect((await pedir(puerta.puerto, "GET", "/desarrollo/")).estado).toBe(502);
});

it("sin Lanzadera, arranca, su salud responde y no deja pasar a nadie", async () => {
  puerta = await arrancarPuerta({ lanzadera: "no-existe:8000", comunes: "no-existe:8001" });
  expect((await pedir(puerta.puerto, "GET", "/-/salud")).estado).toBe(200);
  expect((await pedir(puerta.puerto, "GET", "/desarrollo/api/x")).estado).toBe(503);
  expect((await pedir(puerta.puerto, "GET", "/")).estado).toBe(502);
});

it.each([
  ["sin la Lanzadera", { PUERTA_SERVICIOS_COMUNES: "b:1" }, "PUERTA_LANZADERA"],
  ["sin una aplicación", { PUERTA_LANZADERA: "a:1" }, "PUERTA_SERVICIOS_COMUNES"],
  [
    "con un valor que añade directivas",
    { PUERTA_LANZADERA: "a:1; return 200", PUERTA_SERVICIOS_COMUNES: "b:1" },
    "PUERTA_LANZADERA",
  ],
  [
    "con un resolver que no es una IP",
    { PUERTA_LANZADERA: "a:1", PUERTA_SERVICIOS_COMUNES: "b:1", PUERTA_RESOLVER: "dns" },
    "PUERTA_RESOLVER",
  ],
] as [string, Record<string, string>, string][])(
  "%s se niega a arrancar y dice qué falta",
  (_caso, ajustes, nombre) => {
    const r = arranqueFallido(ajustes);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(nombre);
  },
);
