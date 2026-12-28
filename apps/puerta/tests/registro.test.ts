import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { arrancarPuerta, type Falso, type Puerta, pedir, servidorFalso } from "./ayudas.js";

/* Cada petición deja una línea, sin nada que haya escrito quien llama y con el motivo si se queda en la puerta. */

/** Lo que alguien puede escribir en una dirección. */
const DATO = "persona.prueba07";
const NAVEGA: [string, string] = ["Sec-Fetch-Mode", "navigate"];
const quien = (nombre: string): [string, string] => ["Cookie", `lanzadera_sid=${nombre}`];
const PASE = "a.b.c";

let lanzadera: Falso;
let comunes: Falso;
let puerta: Puerta;

beforeAll(async () => {
  lanzadera = await servidorFalso((req, res) => {
    if (req.url?.startsWith("/se-cae")) return void req.socket.destroy();
    if (req.url !== "/api/interno/pase") return void res.end("web");
    const cookie = req.headers.cookie ?? "";
    if (cookie.includes("dentro")) res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
    else if (cookie.includes("sinpermiso")) res.writeHead(403).end();
    else if (cookie.includes("falla")) res.writeHead(500).end();
    else res.writeHead(401).end();
  });
  comunes = await servidorFalso((req, res) => {
    if (req.url?.startsWith("/se-cae")) return void req.socket.destroy();
    const estado = Number(/\/api\/da\/(\d+)/.exec(req.url ?? "")?.[1] ?? 200);
    res.writeHead(estado).end("aplicacion");
  });
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    comunes: en(comunes),
    // Una dirección reservada para documentación: nadie contesta.
    expedientes: "192.0.2.1:8000",
  });
});
afterAll(async () => {
  puerta?.parar();
  await lanzadera?.cerrar();
  await comunes?.cerrar();
});

const lineaDe = async (correlacion: string) => {
  const buscar = () =>
    puerta
      .registros()
      .split("\n")
      .find((l) => l.includes(correlacion)) ?? "";
  await expect.poll(buscar).not.toBe("");
  return buscar();
};

type Caso = [
  que: string,
  metodo: string,
  ruta: string,
  cabeceras: [string, string][],
  esperado: { status: number; reason: string; kind: string; application?: string; method?: string },
];
const DENTRO = quien("dentro");

it.each<Caso>([
  [
    "la web de la Lanzadera",
    "GET",
    `/personas/${DATO}`,
    [],
    { status: 200, reason: "", kind: "pagina" },
  ],
  [
    "la API de una aplicación",
    "PUT",
    `/desarrollo/api/tareas/${DATO}?q=${DATO}`,
    [DENTRO],
    { status: 200, reason: "", kind: "api", application: "servicios-comunes" },
  ],
  [
    "la salud de una aplicación",
    "GET",
    "/desarrollo/api/healthz",
    [],
    { status: 200, reason: "", kind: "salud", application: "servicios-comunes" },
  ],
  ...[400, 403, 404, 413, 500, 502, 503].map(
    (status): Caso => [
      `un ${status} de la propia aplicación no es un motivo de la puerta`,
      "GET",
      `/desarrollo/api/da/${status}`,
      [DENTRO],
      { status, reason: "", kind: "api", application: "servicios-comunes" },
    ],
  ),
  [
    "ruta ambigua",
    "GET",
    `/desarrollo//api/${DATO}`,
    [DENTRO],
    { status: 400, reason: "ruta_ambigua", kind: "pagina", application: "servicios-comunes" },
  ],
  [
    "sin sesión, en la API",
    "GET",
    `/desarrollo/api/${DATO}`,
    [],
    { status: 401, reason: "sin_sesion", kind: "api", application: "servicios-comunes" },
  ],
  [
    "sin sesión, en una página",
    "GET",
    `/desarrollo/${DATO}`,
    [NAVEGA],
    { status: 302, reason: "sin_sesion", kind: "pagina", application: "servicios-comunes" },
  ],
  [
    "sin acceso, en la API",
    "GET",
    `/desarrollo/api/${DATO}`,
    [quien("sinpermiso")],
    { status: 403, reason: "sin_acceso", kind: "api", application: "servicios-comunes" },
  ],
  [
    "sin acceso, en una página",
    "GET",
    `/desarrollo/${DATO}`,
    [quien("sinpermiso"), NAVEGA],
    { status: 403, reason: "sin_acceso", kind: "pagina", application: "servicios-comunes" },
  ],
  [
    "aplicación sin ajuste",
    "GET",
    `/nc/${DATO}`,
    [DENTRO],
    { status: 404, reason: "aplicacion_sin_ajuste", kind: "pagina", application: "nc" },
  ],
  [
    "la tipografía, que esta puerta no tiene instalada",
    "GET",
    "/-/letra/telefonica-sans-400.woff2",
    [DENTRO],
    { status: 404, reason: "letra_sin_instalar", kind: "pagina" },
  ],
  [
    "la ruta por la que pregunta la puerta",
    "GET",
    `/api/interno/${DATO}`,
    [DENTRO],
    { status: 404, reason: "ruta_reservada", kind: "api" },
  ],
  [
    "la aplicación no contesta",
    "GET",
    `/expedientes/${DATO}`,
    [DENTRO],
    { status: 504, reason: "aplicacion_caida", kind: "pagina", application: "expedientes" },
  ],
  [
    "la aplicación corta",
    "GET",
    `/desarrollo/se-cae/${DATO}`,
    [DENTRO],
    { status: 502, reason: "aplicacion_caida", kind: "pagina", application: "servicios-comunes" },
  ],
  [
    "la Lanzadera corta",
    "GET",
    `/se-cae/${DATO}`,
    [],
    { status: 502, reason: "lanzadera_caida", kind: "pagina" },
  ],
  [
    "la Lanzadera falla al preguntarle",
    "GET",
    `/desarrollo/api/${DATO}`,
    [quien("falla")],
    { status: 503, reason: "lanzadera_caida", kind: "api", application: "servicios-comunes" },
  ],
  [
    "demasiado grande",
    "POST",
    `/desarrollo/api/${DATO}`,
    [DENTRO, ["Content-Length", String(56 * 1024 * 1024)]],
    { status: 413, reason: "demasiado_grande", kind: "api", application: "servicios-comunes" },
  ],
  [
    "un método inventado",
    "PERSONA-PRUEBA",
    `/${DATO}`,
    [],
    { status: 400, reason: "", kind: "pagina", method: "OTRO" },
  ],
])("%s", async (_que, metodo, ruta, cabeceras, { application = "", method, ...esperado }) => {
  const correlacion = randomUUID();
  await pedir(puerta.puerto, metodo, ruta, [...cabeceras, ["X-Correlation-ID", correlacion]]);
  const linea = await lineaDe(correlacion);
  expect(JSON.parse(linea)).toMatchObject({
    ...esperado,
    application,
    method: method ?? metodo,
    correlation_id: correlacion,
  });
  expect(linea).not.toContain(DATO);
});

it("lo que ni siquiera es una petición también deja su motivo, y nada de ella", async () => {
  await pedir(puerta.puerto, "GET", `/${DATO}`, [["Host", `dos ${DATO}`]]);
  await expect
    .poll(() => puerta.registros())
    .toMatch(/"status":400,"reason":"peticion_incorrecta"/);
  const texto = puerta.registros();
  expect(texto).not.toContain(DATO);
  expect(texto).not.toContain('"path"');
});
