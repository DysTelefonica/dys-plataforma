import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { abrirCarpeta, borrarFichero } from "../src/server/fichero-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const AUDITORIAS = "/api/auditorias";
const DOCUMENTOS = "/api/auditorias/1/documentos";
const DE_DOCUMENTOS = [
  ["POST", DOCUMENTOS],
  ["PUT", `${DOCUMENTOS}/1`],
  ["DELETE", `${DOCUMENTOS}/1`],
] as const;
const RUTAS = [
  ["POST", AUDITORIAS],
  ["PUT", `${AUDITORIAS}/1`],
  ["DELETE", `${AUDITORIAS}/1`],
  ...DE_DOCUMENTOS,
] as const;

let base: string;
let carpeta: string;
let claves: Claves;
let app: FastifyInstance;
/** Nadie llega a conectarse a esta base: lo que se prueba aquí se decide antes. */
const crear = (env: Record<string, string | undefined>, conBase = true) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ...env }), {
    logger,
    ...(conBase && { db: createDb<Database>("postgres://localhost:1/ninguna", logger) }),
  });
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "nc-auditorias-sin-base-"));
  carpeta = join(base, "Auditorias");
  await mkdir(carpeta);
  claves = await crearClaves();
  app = await crear({ ANEXOS_AUDITORIAS_FS_RAIZ: carpeta, ANEXOS_MAX_MB: "1" });
});
afterAll(async () => {
  await app.close();
  await rm(base, { recursive: true });
});

const cabeceras = async (permisos: object = { EsUsuarioCalidad: true }) => ({
  [CABECERA_PASE]: await firmarPase(claves, permisos),
  "sec-fetch-site": "same-origin",
});

it.each(RUTAS)("%s %s: un técnico recibe 403 sin que se lea el cuerpo", async (method, url) => {
  let leido = false;
  const payload = new Readable({
    read() {
      leido = true;
      this.push(null);
    },
  });
  const headers = {
    ...(await cabeceras({ EsUsuarioTecnico: true })),
    "content-type": "multipart/form-data; boundary=x",
  };
  const res = await app.inject({ method, url, headers, payload });
  expect([res.statusCode, leido]).toEqual([403, false]);
});

it.each(RUTAS)("%s %s: sin base de datos, 503", async (method, url) => {
  const otra = await crear({ ANEXOS_AUDITORIAS_FS_RAIZ: carpeta }, false);
  const res = await otra.inject({ method, url, headers: await cabeceras() });
  expect([res.statusCode, res.json()]).toEqual([
    503,
    { error: "La edición no está disponible: esta instalación no tiene base de datos." },
  ]);
  await otra.close();
});

it.each(DE_DOCUMENTOS)("%s %s: sin carpeta, o si no está montada, 503", async (method, url) => {
  for (const raiz of [undefined, join(base, "no-montada")]) {
    // La de proyecto no vale para estos.
    const otra = await crear({ ANEXOS_FS_RAIZ: carpeta, ANEXOS_AUDITORIAS_FS_RAIZ: raiz });
    const res = await otra.inject({ method, url, headers: await cabeceras() });
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "Los documentos no están disponibles en esta instalación." },
    ]);
    await otra.close();
  }
  expect(await readdir(base)).toEqual(["Auditorias"]);
});

const TIPO = "Elija el tipo";
const INICIO = "Ponga la fecha de inicio";
const FIN = "Ponga la fecha final";
const POSTERIOR = "No puede ser posterior a la fecha final";
it.each<[string, object | undefined, object]>([
  ["nada", undefined, { tipo: TIPO, fechaInicio: INICIO, fechaFin: FIN }],
  [
    "todo vacío",
    { tipo: "", fechaInicio: "", fechaFin: "" },
    { tipo: TIPO, fechaInicio: INICIO, fechaFin: FIN },
  ],
  [
    "otro tipo, aunque solo cambien las mayúsculas, y días que no existen",
    { tipo: "interna", fechaInicio: "2026-02-30", fechaFin: "2026-13-01" },
    { tipo: TIPO, fechaInicio: INICIO, fechaFin: FIN },
  ],
  [
    "el inicio posterior al final y sin tipo: las dos cosas a la vez",
    { fechaInicio: "2026-03-02", fechaFin: "2026-03-01" },
    { tipo: TIPO, fechaInicio: POSTERIOR },
  ],
  [
    "sin el final, el inicio no se compara",
    { tipo: "Interna", fechaInicio: "2026-03-02" },
    { fechaFin: FIN },
  ],
])("crear una auditoría con %s: 400 y lo dice todo", async (_caso, payload, campos) => {
  const res = await app.inject({
    method: "POST",
    url: AUDITORIAS,
    headers: await cabeceras(),
    ...(payload && { payload }),
  });
  expect([res.statusCode, res.json()]).toEqual([
    400,
    { error: "Faltan datos o hay alguno que no es válido.", campos },
  ]);
});

it("un fichero que pasa del máximo, 413 y no se escribe nada", async () => {
  const fichero = new File([Buffer.alloc(1024 * 1024 + 1)], "grande.pdf");
  const { headers, payload } = await formulario({ titulo: "Grande", fichero });
  const res = await app.inject({
    method: "POST",
    url: DOCUMENTOS,
    headers: { ...(await cabeceras()), ...headers },
    payload,
  });
  expect([res.statusCode, res.json().error]).toEqual([
    413,
    "El fichero supera el tamaño máximo de 1 MB.",
  ]);
  expect(await readdir(carpeta)).toEqual([]);
});

it("solo se borra un fichero de la carpeta de esa auditoría, nunca por una ruta ni por un enlace", async () => {
  const raiz = join(base, "Borrar");
  await mkdir(join(raiz, "2026_Interna", "NC01"), { recursive: true });
  for (const ruta of ["AU_01.pdf", "2026_Interna/AU_01.pdf", "2026_Interna/NC01/AU_01.pdf"]) {
    await writeFile(join(raiz, ruta), "");
  }
  await symlink(join(raiz, "2026_Interna"), join(raiz, "2027_Interna"), "junction");
  const donde = abrirCarpeta(raiz, 1);
  if (!donde) throw new Error("Falta la carpeta");
  for (const [nombre, subcarpeta] of [
    // Sin nombre de auditoría no se baja a la raíz.
    ["AU_01.pdf", ""],
    ["AU_01.pdf", "."],
    ["AU_01.pdf", ".."],
    ["AU_01.pdf", "2026_Interna/NC01"],
    ["AU_01.pdf", "2027_Interna"],
    ["NC01/AU_01.pdf", "2026_Interna"],
    ["../AU_01.pdf", "2026_Interna"],
    ["", "2026_Interna"],
  ] as const) {
    await expect(borrarFichero(donde, nombre, subcarpeta)).rejects.toMatchObject({
      causa: "clave-invalida",
    });
  }
  await borrarFichero(donde, "AU_01.pdf", "2026_Interna");
  // Que ya no esté no es un error.
  await borrarFichero(donde, "AU_01.pdf", "2026_Interna");
  expect((await readdir(raiz)).toSorted()).toEqual(["2026_Interna", "2027_Interna", "AU_01.pdf"]);
  expect(await readdir(join(raiz, "2026_Interna"))).toEqual(["NC01"]);
  expect(await readdir(join(raiz, "2026_Interna", "NC01"))).toEqual(["AU_01.pdf"]);
});
