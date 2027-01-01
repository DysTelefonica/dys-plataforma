import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { adaptadorAnexosFs, ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

type Almacen = NonNullable<Parameters<typeof buildApp>[1]["almacen"]>;
const PERFILES = ["EsUsuarioAdministrador", "EsUsuarioCalidad", "EsUsuarioTecnico"];
const SUPLANTACION = {
  actor_id_lanzadera: "900001",
  actor_nombre: "Persona Prueba01",
  modo: "ver",
};
const SIN_ADJUNTO = "No se ha encontrado el adjunto en esta solicitud.";
const SIN_FICHERO = "El fichero de este documento no está en la carpeta de documentos de Condor.";
const SIN_CARPETA =
  "Ahora no se pueden descargar documentos porque su carpeta no está disponible en el servidor.";
const NO_LEIDO =
  "No se ha podido leer el fichero de este documento. Vuelva a intentarlo más tarde.";

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[];
/** `carpeta` is the one of the documents; `base`, what is outside it. */
let base: string;
let carpeta: string;

async function crearApp(almacen?: Almacen, conBd = true) {
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const opciones = { serviceName: "prueba", environment: "test", stdout: sink, stderr: sink };
  const logger = createLogger({ ...opciones, level: "DEBUG" });
  const config = loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });
  const db = conBd ? createDb<Database>(bd.url, logger) : undefined;
  return buildApp(config, { logger, db, almacen });
}
async function otraApp(almacen?: Almacen, conBd = true) {
  const otra = await crearApp(almacen, conBd);
  onTestFinished(() => otra.close());
  return otra;
}
beforeEach(async () => {
  lineas = [];
  base = await mkdtemp(join(tmpdir(), "condor-descargas-"));
  carpeta = join(base, "ANEXOS");
  await mkdir(carpeta);
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await crearApp(adaptadorAnexosFs(carpeta));
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
  await rm(base, { recursive: true, force: true });
});

const cabeceras = async (permisos: Record<string, boolean>, extra = {}) => ({
  [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003", ...extra }),
});
const TECNICO = { EsUsuarioTecnico: true };
const pedir = async (ruta: string, permisos = TECNICO as Record<string, boolean>, servidor = app) =>
  servidor.inject({ url: `/api/${ruta}`, headers: await cabeceras(permisos) });
const guardar = (nombre: string, contenido: string | Buffer) =>
  writeFile(join(carpeta, nombre), contenido);

/** On 1003, which has no attachments in the seed. Returns its path. */
async function insertar(nombre: string) {
  const { rows } = await sql<{ id: number }>`INSERT INTO condor_legacy.tbadjuntos
    (idsolicitud, nombrearchivo, fechasubida, usuariosubida)
    VALUES (1003, ${nombre}, '2026-12-01', 'Persona Prueba09') RETURNING idadjunto AS id`.execute(
    bd.db,
  );
  return `solicitudes/1003/adjuntos/${rows[0]?.id}`;
}
async function esperarError(ruta: string, estado: number, error: string, servidor = app) {
  const res = await pedir(ruta, TECNICO, servidor);
  expect([res.statusCode, res.json()], ruta).toEqual([estado, { error }]);
  expect(res.headers["content-disposition"]).toBeUndefined();
}
it("[CON-014/descargar-adjunto] cualquier perfil lo recibe entero, siempre como descarga, y no se escribe nada", async () => {
  const nombre = "Informe año 2026; 'versión' (1) 50% #2.pdf";
  const contenido = Buffer.alloc(5_000_000, "datos inventados ");
  const ruta = await insertar(nombre);
  await guardar(nombre, contenido);
  const filas = () => sql`SELECT * FROM condor_legacy.tbadjuntos ORDER BY 1`.execute(bd.db);
  const antes = (await filas()).rows;
  for (const perfil of PERFILES) {
    const res = await pedir(ruta, { [perfil]: true });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(contenido)).toBe(true);
    expect(res.headers).toMatchObject({
      "content-type": "application/octet-stream",
      "content-length": "5000000",
      "content-disposition":
        "attachment; filename*=UTF-8''Informe%20a%C3%B1o%202026%3B%20%27versi%C3%B3n%27%20%281%29%2050%25%20%232.pdf",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
  }
  expect((await filas()).rows).toEqual(antes);
  expect(await readdir(carpeta)).toEqual([nombre]);
  expect((await sql`SELECT * FROM condor.auditoria`.execute(bd.db)).rows).toEqual([]);
});

const historial = async () => (await pedir("solicitudes/1005/historial")).json();
it("[CON-009/documento-de-cada-estado] se descarga con el número que da el historial", async () => {
  await guardar("pc-0118-v1.docx", "de Validación");
  const { estados } = await historial();
  const { detalle } = estados.find((e: { nombre: string }) => e.nombre === "VALIDACIÓN");
  expect((await pedir(`solicitudes/1005/adjuntos/${detalle.idAdjunto}`)).body).toBe(
    "de Validación",
  );
});

it("[CON-009/documento-de-cada-envio-rac] se descarga con el número que da el historial", async () => {
  await guardar("pc-0118-v1.docx", "del RAC");
  const { enviosRac } = await historial();
  const id = enviosRac.find((e: { idAdjunto: number | null }) => e.idAdjunto)?.idAdjunto;
  expect((await pedir(`solicitudes/1005/adjuntos/${id}`)).body).toBe("del RAC");
});

it("[CON-009/documento-original-de-la-peticion] se descarga con la petición que da el resumen de la solicitud", async () => {
  await guardar("peticion-1-original.pdf", "original");
  const { idPeticion } = (await pedir("solicitudes/1003")).json();
  expect((await pedir(`peticiones/${idPeticion}/documento`)).body).toBe("original");
});

it("[CON-015/abrir-documento] cualquier perfil descarga el de esa petición, y cada falta tiene su texto", async () => {
  await esperarError("peticiones/1/documento", 404, SIN_FICHERO);
  await guardar("peticion-1-original.pdf", "original");
  for (const perfil of PERFILES) {
    const res = await pedir("peticiones/1/documento", { [perfil]: true });
    expect([res.statusCode, res.body]).toEqual([200, "original"]);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; .*peticion-1-original\.pdf$/);
  }
  const sinDocumento = "La petición no tiene documento original registrado.";
  await esperarError("peticiones/2/documento", 404, sinDocumento);
  await sql`UPDATE condor_legacy.tbpeticionessubadjuntos SET nombrearchivo = ''`.execute(bd.db);
  await esperarError("peticiones/1/documento", 404, sinDocumento);
  await esperarError("peticiones/9999/documento", 404, "No se ha encontrado la petición.");
  await sql`UPDATE condor_legacy.tbpeticionessub SET idexpediente = 999`.execute(bd.db);
  const sinExpediente = "No se ha encontrado el expediente de la petición.";
  await esperarError("peticiones/1/documento", 404, sinExpediente);
});

it("si falla la primera lectura responde como si no se pudiera leer, sin cabecera de descarga", async () => {
  const flujo = new Readable({
    read() {
      this.destroy(Object.assign(new Error("EBUSY, read 'centinela'"), { code: "EBUSY" }));
    },
  });
  const otra = await otraApp({ leer: async () => ({ flujo, bytes: 10 }) });
  await esperarError(await insertar("centinela.pdf"), 502, NO_LEIDO, otra);
  expect(flujo.destroyed).toBe(true);
  expect(lineas.join("")).toContain("EBUSY");
  expect(lineas.join("")).not.toContain("centinela");
});

it("un fichero vacío también se descarga", async () => {
  await guardar("vacio.pdf", "");
  const res = await pedir(await insertar("vacio.pdf"));
  expect([res.statusCode, res.headers["content-length"], res.body]).toEqual([200, "0", ""]);
});

it("no pide al almacén los nombres de dispositivo, pero sí los que se les parecen", async () => {
  const pedidos: string[] = [];
  const leer = async (nombre: string) => {
    pedidos.push(nombre);
    return { flujo: Readable.from(["x"]), bytes: 1 };
  };
  const otra = await otraApp({ leer });
  for (const nombre of ["NUL", "con.pdf", "Prn", "AUX .txt", "x\\com1.log", "lpt9", "a/nul.a.b"])
    await esperarError(await insertar(nombre), 404, SIN_FICHERO, otra);
  const parecidos = ["console.txt", "com10.pdf"];
  for (const nombre of parecidos)
    expect((await pedir(await insertar(nombre), TECNICO, otra)).statusCode).toBe(200);
  expect(pedidos).toEqual(parecidos);
});

it("el adjunto de otra solicitud responde igual que uno que no existe", async () => {
  await guardar("pc-0142-propuesta.pdf", "ajeno");
  const respuestas = [];
  for (const ruta of ["1002/adjuntos/1", "1002/adjuntos/9999", "9999/adjuntos/1"]) {
    const { statusCode, body, headers } = await pedir(`solicitudes/${ruta}`);
    const { date, "x-correlation-id": _, ...resto } = headers;
    respuestas.push({ statusCode, body, resto });
  }
  expect(respuestas[0]).toMatchObject({
    statusCode: 404,
    body: JSON.stringify({ error: SIN_ADJUNTO }),
  });
  expect(respuestas).toEqual([respuestas[0], respuestas[0], respuestas[0]]);
  // As in the summary, a solicitud without its expediente does not open.
  await sql`UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999`.execute(bd.db);
  await esperarError("solicitudes/1001/adjuntos/1", 404, SIN_ADJUNTO);
});

it("de un nombre guardado con ruta solo abre el fichero de la carpeta de Condor, nunca el de fuera", async () => {
  const fuera = join(base, "centinela.pdf");
  await writeFile(fuera, "de fuera");
  const rutas = await Promise.all(
    ["..\\centinela.pdf", "../centinela.pdf", fuera, "\\\\equipo\\x\\centinela.pdf"].map(insertar),
  );
  for (const ruta of rutas) await esperarError(ruta, 404, SIN_FICHERO);
  await guardar("centinela.pdf", "de dentro");
  for (const ruta of rutas) {
    const res = await pedir(ruta);
    expect(res.body).toBe("de dentro");
    expect(res.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''centinela.pdf");
  }
  expect(lineas.join("")).not.toContain("centinela");
});

it("la ficha de una petición da el nombre de su documento sin la ruta guardada", async () => {
  await sql`UPDATE condor_legacy.tbpeticionessubadjuntos
    SET nombrearchivo = ${"\\\\equipo\\x\\original.pdf"} WHERE idpeticionsub = 1`.execute(bd.db);
  expect((await pedir("peticiones/1")).json().documento.nombre).toBe("original.pdf");
});

it("rechaza sin abrirlo un nombre que no es el de un fichero, y un enlace", async () => {
  const fuera = join(base, "fuera");
  await mkdir(fuera);
  await symlink(fuera, join(carpeta, "enlace"), "junction");
  const nombres = ["", ".", "..", "x\\..", "x/", "C:a.pdf", "a.pdf:b", "a\r\nb.pdf", 'a"b.pdf'];
  nombres.push("a.pdf.", "NUL", "con.pdf", "x\\lpt1.txt", "enlace");
  for (const nombre of nombres) await esperarError(await insertar(nombre), 404, SIN_FICHERO);
});

it("sin carpeta, o si no se puede leer, lo dice sin dar la ruta, y lo demás sigue funcionando", async () => {
  const ruta = await insertar("centinela.pdf");
  await esperarError(ruta, 404, SIN_FICHERO);
  const sinCarpeta = [undefined, adaptadorAnexosFs(join(base, "centinela"))];
  for (const almacen of sinCarpeta) {
    const otra = await otraApp(almacen);
    await esperarError(ruta, 503, SIN_CARPETA, otra);
    await esperarError("peticiones/1/documento", 503, SIN_CARPETA, otra);
    expect((await pedir("solicitudes/1003/adjuntos", TECNICO, otra)).statusCode).toBe(200);
  }
  const cause = Object.assign(new Error("EACCES, open 'centinela'"), { code: "EACCES" });
  const leer = () => Promise.reject(new ErrorAlmacenAnexos("error-lectura", "x", { cause }));
  await esperarError(ruta, 502, NO_LEIDO, await otraApp({ leer }));
  expect(lineas.join("")).toContain("EACCES");
  expect(lineas.join("")).not.toContain("centinela");
});

it("envía el fichero según lo lee; si el cliente se va o falla la lectura, lo cierra", async () => {
  const ruta = await insertar("centinela.pdf");
  let flujo = new Readable();
  const leer = async () => ({ flujo, bytes: 1e12 });
  const otra = await otraApp({ leer });
  await otra.listen({ port: 0, host: "127.0.0.1" });
  const url = `http://127.0.0.1:${(otra.server.address() as AddressInfo).port}/api/${ruta}`;
  const empezar = async () => {
    // It never ends: the first bytes only arrive if it is not read whole before.
    flujo = new Readable({ read() {} });
    flujo.push("primero");
    const res = await fetch(url, { headers: await cabeceras(TECNICO) });
    const lector = (res.body as ReadableStream<Uint8Array>).getReader();
    expect(Buffer.from((await lector.read()).value ?? []).toString()).toBe("primero");
    return lector;
  };
  await (await empezar()).cancel();
  await vi.waitFor(() => expect(flujo.destroyed).toBe(true));
  const lector = await empezar();
  flujo.destroy(Object.assign(new Error("EIO, read 'centinela'"), { code: "EIO" }));
  await expect(lector.read()).rejects.toThrow();
  expect(lineas.join("")).not.toContain("centinela");
});

it("viendo como otra persona queda anotado antes de servirlo, y el nombre no llega al registro", async () => {
  await guardar("pc-0142-plano.pdf", "centinela");
  const headers = await cabeceras(TECNICO, { suplantacion: SUPLANTACION });
  const url = "/api/solicitudes/1001/adjuntos/2";
  expect((await app.inject({ url, headers })).body).toBe("centinela");
  await pedir("solicitudes/1001/adjuntos/1");
  await pedir("peticiones/1/documento");
  expect(lineas.join("")).not.toMatch(/pc-0142|original\.pdf|centinela|condor-descargas/);
  const filas = () => sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria`.execute(bd.db);
  expect((await filas()).rows).toEqual([{ actor_id: 900001, sujeto_id: 900003, ruta: url }]);
  await sql`DROP TABLE condor.auditoria`.execute(bd.db);
  const sinAnotar = await app.inject({ url, headers });
  expect(sinAnotar.statusCode).toBe(500);
  expect(sinAnotar.body).not.toContain("centinela");
});

it("responde 400, 401, 403 y 503 sin base de datos, como la ficha", async () => {
  const sinBd = await otraApp(adaptadorAnexosFs(carpeta), false);
  for (const ruta of ["solicitudes/1001/adjuntos/1", "peticiones/1/documento"]) {
    expect((await app.inject({ url: `/api/${ruta}` })).statusCode).toBe(401);
    expect((await pedir(ruta, {})).statusCode).toBe(403);
    expect((await pedir(ruta, TECNICO, sinBd)).statusCode).toBe(503);
  }
  for (const id of ["0", "1e3", "abc", "2147483648", "..%2F1", "%00"]) {
    await esperarError(`solicitudes/${id}/adjuntos/1`, 400, "El número de solicitud no es válido.");
    await esperarError(
      `solicitudes/1001/adjuntos/${id}`,
      400,
      "El número de adjunto no es válido.",
    );
    await esperarError(`peticiones/${id}/documento`, 400, "El número de petición no es válido.");
  }
});
