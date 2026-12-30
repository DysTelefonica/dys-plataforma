import { afterEach, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  arranqueFallido,
  type Falso,
  type Puerta,
  pedir,
  type Recibida,
  servidorFalso,
  usuarioDeLaImagen,
  valores,
} from "./ayudas.js";

let puerta: Puerta | undefined;
let lanzadera: Falso | undefined;
let expedientes: Falso | undefined;
afterEach(async () => {
  puerta?.parar();
  await lanzadera?.cerrar();
  await expedientes?.cerrar();
  puerta = undefined;
  lanzadera = undefined;
  expedientes = undefined;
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

it("una aplicación sin su ajuste no está: 404 sin preguntar a la Lanzadera, y las demás funcionan", async () => {
  lanzadera = await servidorFalso((_req, res) => {
    res.writeHead(204, { "x-lanzadera-pase": "a.b.c" }).end();
  });
  expedientes = await servidorFalso((_req, res) => res.end("expedientes"));
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({ lanzadera: en(lanzadera), expedientes: en(expedientes) });
  const token: [string, string] = ["Authorization", "Bearer abc"];
  for (const ruta of [
    "/desarrollo",
    "/desarrollo/",
    "/desarrollo/api/healthz",
    "/desarrollo/api/x",
    "/nc",
    "/nc/",
    "/nc/api/healthz",
    "/nc/api/x",
    "/riesgos",
    "/riesgos/",
    "/riesgos/api/healthz",
    "/riesgos/api/x",
    "/seguridad",
    "/seguridad/",
    "/seguridad/api/healthz",
    "/seguridad/api/x",
    "/hps",
    "/hps/",
    "/hps/api/healthz",
    "/hps/api/x",
    "/condor",
    "/condor/",
    "/condor/api/healthz",
    "/condor/api/x",
    "/apgedys",
    "/apgedys/",
    "/apgedys/api/healthz",
    "/apgedys/api/x",
  ]) {
    expect((await pedir(puerta.puerto, "GET", ruta, [token])).estado).toBe(404);
  }
  expect((await pedir(puerta.puerto, "POST", "/desarrollo/api/token")).estado).toBe(404);
  expect(lanzadera.recibidas).toEqual([]);
  expect(puerta.registros()).toContain("sin PUERTA_SERVICIOS_COMUNES");
  expect(puerta.registros()).toContain("sin PUERTA_NO_CONFORMIDADES");
  expect(puerta.registros()).toContain("sin PUERTA_RIESGOS");
  expect(puerta.registros()).toContain("sin PUERTA_SEGURIDAD");
  expect(puerta.registros()).toContain("sin PUERTA_HPS");
  expect(puerta.registros()).toContain("sin PUERTA_CONDOR");
  expect(puerta.registros()).toContain("sin PUERTA_APGEDYS");

  const r = await pedir(puerta.puerto, "GET", "/expedientes/lista?a=1");
  expect(r.cuerpo).toContain("expedientes");
  expect(valores(lanzadera.recibidas[0] as Recibida, "X-Puerta-Aplicacion")).toEqual([
    "expedientes",
  ]);
  expect(expedientes.recibidas[0]).toMatchObject({ url: "/lista?a=1" });
});

it("Expedientes no admite máquinas: un token no evita preguntar a la Lanzadera", async () => {
  lanzadera = await servidorFalso((_req, res) => res.writeHead(401).end());
  expedientes = await servidorFalso((_req, res) => res.end("expedientes"));
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({ lanzadera: en(lanzadera), expedientes: en(expedientes) });
  const token: [string, string] = ["Authorization", "Bearer abc"];
  expect((await pedir(puerta.puerto, "GET", "/expedientes/api/x", [token])).estado).toBe(401);
  expect((await pedir(puerta.puerto, "POST", "/expedientes/api/token")).estado).toBe(401);
  expect(expedientes.recibidas).toEqual([]);
});

it("sin Lanzadera, arranca, su salud responde y no deja pasar a nadie", async () => {
  puerta = await arrancarPuerta({ lanzadera: "no-existe:8000", comunes: "no-existe:8001" });
  expect((await pedir(puerta.puerto, "GET", "/-/salud")).estado).toBe(200);
  expect((await pedir(puerta.puerto, "GET", "/desarrollo/api/x")).estado).toBe(503);
  expect((await pedir(puerta.puerto, "GET", "/")).estado).toBe(502);
});

it("no se ejecuta como root", () => {
  expect(usuarioDeLaImagen()).toMatch(/^[1-9][0-9]*$/);
});

it.each([
  ["sin la Lanzadera", { PUERTA_SERVICIOS_COMUNES: "b:1" }, "PUERTA_LANZADERA"],
  [
    "con la dirección de una aplicación mal escrita",
    { PUERTA_LANZADERA: "a:1", PUERTA_EXPEDIENTES: "https://b" },
    "PUERTA_EXPEDIENTES",
  ],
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
    expect(r.stderr).toContain(`falta ${nombre} `);
  },
);
