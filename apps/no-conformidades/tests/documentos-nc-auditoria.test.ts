import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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
const DOCUMENTOS = "/api/nc-auditoria/4/documentos";
const DE_TAREA = "/api/nc-auditoria/4/tareas/411/documentos";
const TAREAS = "/api/nc-auditoria/4/acciones/41/tareas";
const RUTAS = [
  ["POST", DOCUMENTOS],
  ["POST", DE_TAREA],
  ["PUT", `${DOCUMENTOS}/1`],
  ["DELETE", `${DOCUMENTOS}/1`],
] as const;
const SIN_ALMACEN = { error: "Los documentos no están disponibles en esta instalación." };

let base: string;
let carpeta: string;
let claves: Claves;
let app: FastifyInstance;
/** Nadie llega a conectarse a esta base: lo que se prueba aquí se decide antes. */
const crear = (env: Record<string, string | undefined>) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ...env }), {
    logger,
    db: createDb<Database>("postgres://localhost:1/ninguna", logger),
  });
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "nc-auditoria-sin-base-"));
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
const mandar = async (url: string, campos: Record<string, string | File>, en = app) => {
  const { headers, payload } = await formulario(campos);
  const todas = { ...(await cabeceras()), ...headers };
  const res = await en.inject({ method: "POST", url, headers: todas, payload });
  return { estado: res.statusCode, cuerpo: res.json() };
};

it.each([...RUTAS, ["POST", "/api/auditorias/1/documentos"]] as const)(
  "%s %s: un técnico recibe 403 sin que se lea el cuerpo",
  async (method, url) => {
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
  },
);

it.each(RUTAS)("%s %s: sin su carpeta, o si no está montada, 503", async (method, url) => {
  for (const raiz of [undefined, join(base, "no-montada")]) {
    // La de proyecto no vale para estos.
    const otra = await crear({ ANEXOS_FS_RAIZ: carpeta, ANEXOS_AUDITORIAS_FS_RAIZ: raiz });
    const res = await otra.inject({ method, url, headers: await cabeceras() });
    expect([res.statusCode, res.json()]).toEqual([503, SIN_ALMACEN]);
    await otra.close();
  }
  expect(await readdir(base)).toEqual(["Auditorias"]);
});

it("un fichero que pasa del máximo, 413, también como evidencia; sin carpeta, la evidencia es 503", async () => {
  const fichero = new File([Buffer.alloc(1024 * 1024 + 1)], "grande.pdf");
  const grande = { error: "El fichero supera el tamaño máximo de 1 MB." };
  for (const [url, campos] of [
    [DOCUMENTOS, { titulo: "Grande", fichero }],
    [DE_TAREA, { titulo: "Grande", fichero }],
    [TAREAS, { datos: "{}", evidencia: fichero }],
  ] as const) {
    expect(await mandar(url, campos)).toMatchObject({ estado: 413, cuerpo: grande });
  }
  expect(await readdir(carpeta)).toEqual([]);
  const otra = await crear({ ANEXOS_FS_RAIZ: carpeta });
  const evidencia = new File(["x"], "a.pdf");
  expect(await mandar(TAREAS, { datos: "{}", evidencia }, otra)).toEqual({
    estado: 503,
    cuerpo: SIN_ALMACEN,
  });
  await otra.close();
});

it("un fichero se borra de la carpeta de su NC o de su tarea; cada nombre es una sola carpeta", async () => {
  const raiz = join(base, "Borrar");
  const deTarea = ["2026_Interna", "NC01", "AR01"];
  await mkdir(join(raiz, ...deTarea), { recursive: true });
  await writeFile(join(raiz, ...deTarea, "AR01_01.pdf"), "");
  await writeFile(join(raiz, "2026_Interna", "NC01", "AR01_01.pdf"), "");
  const donde = abrirCarpeta(raiz, 1);
  if (!donde) throw new Error("Falta la carpeta");
  for (const mala of [
    ["2026_Interna/NC01", "AR01"],
    ["2026_Interna", "NC01", ".."],
    ["2026_Interna", "", "AR01"],
    ["2026_Interna", "NC01\\AR01"],
  ]) {
    await expect(borrarFichero(donde, "AR01_01.pdf", mala)).rejects.toMatchObject({
      causa: "clave-invalida",
    });
  }
  await borrarFichero(donde, "AR01_01.pdf", deTarea);
  expect(await readdir(join(raiz, ...deTarea))).toEqual([]);
  expect((await readdir(join(raiz, "2026_Interna", "NC01"))).toSorted()).toEqual([
    "AR01",
    "AR01_01.pdf",
  ]);
  await rm(raiz, { recursive: true });
});
