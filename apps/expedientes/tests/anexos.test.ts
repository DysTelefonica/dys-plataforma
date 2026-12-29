import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type OpcionesGuardar,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import { claveAnexo, EXTENSIONES_ANEXO, MENSAJES_ANEXOS } from "../src/shared/anexos.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Pestaña Anexos de la ficha (Form_FormExpedienteDocumentacion.cls; RegistrarAnexo
 * ExpedienteOperaciones.cls:1530-1570 y EliminarAnexo :2656-2693; AbrirEnLocal FUNCIONES UTILES.bas:3068-3112):
 * listar, añadir (fila en la transacción y después el fichero, L5), abrir y eliminar (fila, commit y luego fichero).
 * Paridad: añadir NO registra último cambio ni avisa a E2E; eliminar registra el último cambio. Cada valor
 * esperado está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let raiz: string;
let stdout: string[];
let stderr: string[];
let avisos: number[];

/** Fallos y ganchos que un test inyecta en el almacén real. */
const fallo = {
  leer: false,
  guardar: false,
  borrar: false,
  /** El renombrado final (`confirmar`) falla. */
  confirmar: false,
  /** Sustituye el plazo sin datos que pide la ruta, para no esperar un minuto. */
  sinDatosMs: undefined as number | undefined,
  /** Se ejecuta justo antes de borrar un fichero. */
  alBorrar: undefined as (() => Promise<void>) | undefined,
};
/** Las opciones con que la ruta pidió recibir cada cuerpo. */
const recibidas: OpcionesGuardar[] = [];

const TRAMITADORA1_ID = { id: 0, lanzadera: 0 };
const ADMIN1_ID = { id: 0, lanzadera: 0 };
const EXP = 9511;
const OTRO = 9512;
const VACIO = 9513;
const IDS = [EXP, OTRO, VACIO] as const;
const MAX_BYTES = 1000;

const url = (id: number | string, resto = "") => `/api/expedientes/${id}/anexos${resto}`;
const subir = (
  id: number | string,
  nombre: string | null,
  contenido: Buffer | string = "contenido",
  headers: Record<string, string> = cookie,
) =>
  app.inject({
    method: "POST",
    url: `${url(id)}${nombre === null ? "" : `?nombre=${encodeURIComponent(nombre)}`}`,
    headers: { ...headers, "content-type": "application/octet-stream" },
    payload: Buffer.from(contenido),
  });
const abrir = (
  id: number | string,
  doc: number | string,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "GET", url: url(id, `/${doc}`), headers });
const borrar = (
  id: number | string,
  doc: number | string,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "DELETE", url: url(id, `/${doc}`), headers });
const listar = (id: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "GET", url: url(id), headers });

type Fila = Record<string, unknown>;
const filas = async (id: number): Promise<Fila[]> =>
  (
    await sql<Fila>`SELECT iddocumento, nombredocumento FROM expedientes_legacy.tbexpedientesanexos
      WHERE idexpediente = ${id} ORDER BY iddocumento`.execute(bd.db)
  ).rows;
const carpeta = (id: number) => join(raiz, "ANEXOS", String(id).padStart(5, "0"));
const ficheros = async (id: number): Promise<string[]> =>
  (await readdir(carpeta(id)).catch(() => [])).sort();
const ultimoCambio = async () =>
  (
    await sql<Fila>`SELECT idexpediente, idusuariocambio FROM expedientes_legacy.tbultimocambio`.execute(
      bd.db,
    )
  ).rows;
const fechaUltimoCambio = async (id: number) =>
  (
    await sql<{ f: string | null }>`SELECT fechaultimocambio::text AS f
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0]?.f;
const eventos = (lineas: string[]) => lineas.map((l) => JSON.parse(l) as StructuredLogEvent);

type Subida = {
  escribir: (trozo: string | Buffer) => Promise<void>;
  terminar: (trozo?: string | Buffer) => void;
  cortar: () => void;
  respuesta: Promise<{ estado: number; cuerpo: string }>;
};
const subidas: Subida[] = [];

/** Una subida por un socket de verdad, para dejarla a medias: `inject` entrega el cuerpo entero de golpe. */
async function abrirSubida(
  id: number | string,
  nombre: string,
  { longitud, headers = cookie }: { longitud?: number; headers?: Record<string, string> } = {},
): Promise<Subida> {
  if (!app.server.listening) await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  const peticion = httpRequest({
    host: "127.0.0.1",
    port,
    method: "POST",
    path: `${url(id)}?nombre=${encodeURIComponent(nombre)}`,
    headers: {
      ...headers,
      "content-type": "application/octet-stream",
      ...(longitud !== undefined && { "content-length": String(longitud) }),
    },
  });
  const respuesta = new Promise<{ estado: number; cuerpo: string }>((resolve, reject) => {
    peticion.on("response", (r) => {
      const trozos: Buffer[] = [];
      r.on("data", (t: Buffer) => trozos.push(t));
      r.on("end", () =>
        resolve({ estado: r.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString("utf8") }),
      );
      r.on("error", reject);
    });
    peticion.on("error", reject);
  });
  respuesta.catch(() => undefined); // una subida que se corta a propósito no es un rechazo sin atender
  peticion.flushHeaders();
  const subida: Subida = {
    escribir: (trozo) =>
      new Promise<void>((ok, ko) => peticion.write(trozo, (e) => (e ? ko(e) : ok()))),
    terminar: (trozo) => void peticion.end(trozo),
    cortar: () => void peticion.destroy(),
    respuesta,
  };
  subidas.push(subida);
  return subida;
}

const esperar = async (cumple: () => Promise<boolean>, que: string, ms = 5_000) => {
  const limite = Date.now() + ms;
  while (!(await cumple())) {
    if (Date.now() > limite) throw new Error(`No llegó a ocurrir: ${que}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};
/** Falla con un mensaje claro, en vez de quedarse colgada, si lo que se espera no termina. */
const en = <T>(ms: number, promesa: Promise<T>, que: string): Promise<T> =>
  Promise.race([
    promesa,
    new Promise<never>((_, ko) =>
      setTimeout(() => ko(new Error(`Sigue esperando tras ${ms} ms: ${que}`)), ms).unref(),
    ),
  ]);
/** El evento de auditoría de una subida rechazada (llega aunque el cliente ya no esté para recibir la respuesta). */
async function esperarAuditoriaDeFallo(): Promise<StructuredLogEvent> {
  let encontrado: StructuredLogEvent | undefined;
  await esperar(async () => {
    encontrado = eventos(stdout.concat(stderr)).find(
      (x) => x.event?.action === "anexo.add" && x.event?.outcome === "failure",
    );
    return encontrado !== undefined;
  }, "la auditoría del fallo");
  return encontrado as StructuredLogEvent;
}
const temporales = async (id: number) =>
  (await ficheros(id)).filter((f) => f.startsWith(".") && f.endsWith(".tmp"));
const sesionesInactivas = async () =>
  Number(
    (
      await sql<{ n: string }>`SELECT count(*) AS n FROM pg_stat_activity
        WHERE datname = current_database() AND state LIKE 'idle in transaction%'`.execute(bd.db)
    ).rows[0]?.n,
  );
/** `true` si la fila del expediente se puede bloquear ahora mismo: nadie la retiene. */
async function bloqueoLibre(id: number): Promise<boolean> {
  try {
    await bd.db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ${id} FOR NO KEY UPDATE NOWAIT`.execute(trx);
    });
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === "55P03") return false;
    throw error;
  }
}
/** Un fallo al confirmar (commit), no al insertar: el trigger se evalúa al final de la transacción. */
async function fallarAlConfirmar() {
  await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo al confirmar'; END $$`.execute(bd.db);
  await sql`CREATE CONSTRAINT TRIGGER anx_fallo AFTER INSERT ON expedientes_legacy.tbexpedientesanexos
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(
    bd.db,
  );
}

/** Un anexo ya existente (fila y fichero), como los que dejó el Access. */
async function sembrarAnexo(id: number, nombre: string, contenido: string | null = "viejo") {
  const { rows } = await sql<{
    iddocumento: number;
  }>`INSERT INTO expedientes_legacy.tbexpedientesanexos
    (idexpediente, nombredocumento) VALUES (${id}, ${nombre}) RETURNING iddocumento`.execute(bd.db);
  if (contenido !== null) {
    await mkdir(carpeta(id), { recursive: true });
    await writeFile(join(carpeta(id), nombre.normalize("NFC")), contenido);
  }
  return rows[0]?.iddocumento as number;
}

function almacenConFallos(real: PuertoAlmacenAnexos): PuertoAlmacenAnexos {
  return {
    existe: (c) => real.existe(c),
    async leer(c) {
      if (fallo.leer) throw new ErrorAlmacenAnexos("error-lectura", "la red no responde");
      return real.leer(c);
    },
    async guardar(c, contenido, opciones) {
      if (fallo.guardar) {
        contenido.resume();
        throw new ErrorAlmacenAnexos("error-escritura", "disco lleno");
      }
      return real.guardar(c, contenido, opciones);
    },
    async recibir(c, contenido, opciones) {
      recibidas.push({ ...opciones });
      if (fallo.guardar) {
        contenido.resume();
        throw new ErrorAlmacenAnexos("error-escritura", "disco lleno");
      }
      const recepcion = await real.recibir(c, contenido, {
        ...opciones,
        ...(fallo.sinDatosMs !== undefined && { sinDatosMs: fallo.sinDatosMs }),
      });
      return {
        bytes: recepcion.bytes,
        descartar: () => recepcion.descartar(),
        async confirmar() {
          if (fallo.confirmar) {
            throw new ErrorAlmacenAnexos("error-escritura", "no se puede renombrar");
          }
          await recepcion.confirmar();
        },
      };
    },
    async borrar(c) {
      await fallo.alBorrar?.();
      if (fallo.borrar) throw new ErrorAlmacenAnexos("error-escritura", "no se puede borrar");
      await real.borrar(c);
    },
  };
}

async function crearApp(conAlmacen = true) {
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: {
      async avisar(s) {
        avisos.push(s.expediente);
      },
    } satisfies PuertoAvisoCambioE2E,
    almacenAnexos: conAlmacen
      ? { almacen: almacenConFallos(adaptadorAnexosFs(raiz)), maxBytes: MAX_BYTES }
      : undefined,
    logger: createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: (l) => stdout.push(l) },
      stderr: { write: (l) => stderr.push(l) },
    }),
  });
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1})`.execute(bd.db);
  for (const u of usuarios.rows) {
    const destino = u.email === TRAMITADORA ? TRAMITADORA1_ID : ADMIN1_ID;
    destino.id = u.id;
    destino.lanzadera = u.lanzadera;
  }
});
afterAll(async () => {
  await bd.cerrar();
});

beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), "anexos-ruta-"));
  await limpiarEstado(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(
    bd.db,
  );
  for (const [id, titulo] of [
    [EXP, "Con anexos"],
    [OTRO, "Otro"],
    [VACIO, "Sin anexos"],
  ] as const) {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion)
      VALUES (${id}, ${titulo}, ${`ANX/${id}`}, '2025-01-01 08:00:00', '1')`.execute(bd.db);
  }
  fallo.guardar = false;
  fallo.borrar = false;
  fallo.confirmar = false;
  fallo.sinDatosMs = undefined;
  fallo.alBorrar = undefined;
  recibidas.length = 0;
  stdout = [];
  stderr = [];
  avisos = [];
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  app = await crearApp();
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  for (const subida of subidas.splice(0)) subida.cortar();
  await sql`DROP TRIGGER IF EXISTS anx_fallo ON expedientes_legacy.tbexpedientesanexos`.execute(
    bd.db,
  );
  await app.close();
  await rm(raiz, { recursive: true, force: true });
});

describe("añadir (RegistrarAnexo)", () => {
  it("guarda el fichero en ANEXOS/<id con 5 cifras>/<nombre> y la fila sin pasar iddocumento", async () => {
    const res = await subir(EXP, "Acta de recepción.pdf", "bytes del acta");
    expect(res.statusCode, res.body).toBe(201);
    const [fila] = await filas(EXP);
    expect(fila).toMatchObject({ nombredocumento: "Acta de recepción.pdf" });
    expect(res.json()).toEqual({ id: fila?.iddocumento, nombre: "Acta de recepción.pdf" });
    expect(await ficheros(EXP)).toEqual(["Acta de recepción.pdf"]);
    expect(await readFile(join(carpeta(EXP), "Acta de recepción.pdf"), "utf8")).toBe(
      "bytes del acta",
    );
    expect(claveAnexo(EXP, "Acta de recepción.pdf")).toBe("ANEXOS/09511/Acta de recepción.pdf");
  });

  it("paridad: NO registra último cambio ni avisa a E2E", async () => {
    expect((await subir(EXP, "a.pdf")).statusCode).toBe(201);
    expect(await ultimoCambio()).toEqual([]);
    expect(await fechaUltimoCambio(EXP)).toBeNull();
    expect(avisos).toEqual([]);
  });

  it("un nombre con tildes que llega descompuesto se guarda en NFC (fila y fichero)", async () => {
    const res = await subir(EXP, "Informe an\u0303o\u0301.pdf");
    expect(res.statusCode, res.body).toBe(201);
    const nfc = "Informe an\u0303o\u0301.pdf".normalize("NFC");
    expect((await filas(EXP))[0]?.nombredocumento).toBe(nfc);
    expect(await ficheros(EXP)).toEqual([nfc]);
  });

  it("acepta cada extensión de la lista, también en mayúsculas, y en concreto xsig y yml", async () => {
    expect(EXTENSIONES_ANEXO).toContain("xsig");
    expect(EXTENSIONES_ANEXO).toContain("yml");
    for (const nombre of ["firma.xsig", "config.yml", "FOTO.PNG", "a.tar.zip"]) {
      const res = await subir(EXP, nombre);
      expect(res.statusCode, `${nombre}: ${res.body}`).toBe(201);
    }
    expect((await filas(EXP)).map((f) => f.nombredocumento)).toEqual([
      "firma.xsig",
      "config.yml",
      "FOTO.PNG",
      "a.tar.zip",
    ]);
  });

  it("un fichero vacío se guarda (límite)", async () => {
    expect((await subir(EXP, "vacio.txt", "")).statusCode).toBe(201);
    expect(await readFile(join(carpeta(EXP), "vacio.txt"), "utf8")).toBe("");
  });

  it("el mismo nombre en otro expediente vale", async () => {
    expect((await subir(EXP, "a.pdf")).statusCode).toBe(201);
    expect((await subir(OTRO, "a.pdf")).statusCode).toBe(201);
    expect(await ficheros(OTRO)).toEqual(["a.pdf"]);
  });

  describe("validación del nombre: 400, sin fila ni fichero", () => {
    const casos: [string, string | null, string][] = [
      ["falta el nombre", null, MENSAJES_ANEXOS.vacio],
      ["nombre vacío", "", MENSAJES_ANEXOS.vacio],
      ["solo espacios", "   ", MENSAJES_ANEXOS.vacio],
      ["sin nombre antes de la extensión", ".pdf", MENSAJES_ANEXOS.vacio],
      ...["\\", "/", ":", "*", "?", '"', "<", ">", "|"].map((c): [string, string, string] => [
        `carácter prohibido ${c}`,
        `a${c}b.pdf`,
        MENSAJES_ANEXOS.caracteres,
      ]),
      ["carácter de control", "a\u0001b.pdf", MENSAJES_ANEXOS.caracteres],
      ["ruta absoluta", "/etc/passwd.pdf", MENSAJES_ANEXOS.caracteres],
      ["ruta de Windows", "C:\\datos\\a.pdf", MENSAJES_ANEXOS.caracteres],
      ["salto de carpeta", "../a.pdf", MENSAJES_ANEXOS.caracteres],
      ["dos puntos seguidos", "a..b.pdf", MENSAJES_ANEXOS.puntosSeguidos],
      ["256 caracteres", `${"a".repeat(252)}.pdf`, MENSAJES_ANEXOS.largo],
      ["extensión no permitida", "programa.exe", MENSAJES_ANEXOS.extension],
      ["sin extensión", "sinextension", MENSAJES_ANEXOS.extension],
      ["termina en punto", "a.", MENSAJES_ANEXOS.extension],
      ["doble extensión peligrosa", "a.pdf.exe", MENSAJES_ANEXOS.extension],
    ];
    it.each(casos)("%s", async (_titulo, nombre, mensaje) => {
      const res = await subir(EXP, nombre);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json()).toEqual({ error: mensaje });
      expect(await filas(EXP)).toEqual([]);
      expect(await ficheros(EXP)).toEqual([]);
    });

    it("255 caracteres exactos valen (límite)", async () => {
      const nombre = `${"a".repeat(251)}.pdf`;
      expect((await subir(EXP, nombre)).statusCode).toBe(201);
    });
  });

  it("un nombre repetido, también por mayúsculas, se rechaza (409) sin tocar el fichero ni la fila existentes", async () => {
    expect((await subir(EXP, "Acta.pdf", "original")).statusCode).toBe(201);
    for (const nombre of ["Acta.pdf", "acta.PDF", "ACTA.pdf"]) {
      const res = await subir(EXP, nombre, "otro contenido");
      expect(res.statusCode, nombre).toBe(409);
      expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.repetido });
    }
    expect((await filas(EXP)).map((f) => f.nombredocumento)).toEqual(["Acta.pdf"]);
    expect(await ficheros(EXP)).toEqual(["Acta.pdf"]);
    expect(await readFile(join(carpeta(EXP), "Acta.pdf"), "utf8")).toBe("original");
  });

  it("carrera con el Access: si otro front inserta el mismo nombre (sin confirmar aún) y escribe su fichero, la web da 409 y no lo pisa", async () => {
    // El «Access»: inserta la fila (sin confirmar) y copia su fichero, como RegistrarAnexo.
    const access = await bd.db.startTransaction().execute();
    await sql`INSERT INTO expedientes_legacy.tbexpedientesanexos (idexpediente, nombredocumento)
      VALUES (${EXP}, 'ACTA.pdf')`.execute(access);
    await mkdir(carpeta(EXP), { recursive: true });
    await writeFile(join(carpeta(EXP), "ACTA.pdf"), "ACCESS-CONTENT");
    const web = subir(EXP, "acta.pdf", "WEB-CONTENT");
    // Espera a que la web esté bloqueada en el único de la base y confirma entonces al «Access».
    for (let i = 0; i < 100; i++) {
      const { rows } = await sql<{ n: string }>`SELECT count(*) AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND datname = current_database()`.execute(bd.db);
      if (Number(rows[0]?.n) > 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await access.commit().execute();
    const res = await web;
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.repetido });
    expect((await filas(EXP)).map((f) => f.nombredocumento)).toEqual(["ACTA.pdf"]);
    expect(await readFile(join(carpeta(EXP), "ACTA.pdf"), "utf8")).toBe("ACCESS-CONTENT");
    expect(await ficheros(EXP)).toEqual(["ACTA.pdf"]);
  });

  it("la fila se inserta antes que el fichero: un fichero sin fila (huérfano) con ese nombre se sustituye", async () => {
    await mkdir(carpeta(EXP), { recursive: true });
    await writeFile(join(carpeta(EXP), "huerfano.pdf"), "huérfano");
    expect((await subir(EXP, "huerfano.pdf", "nuevo")).statusCode).toBe(201);
    expect(await readFile(join(carpeta(EXP), "huerfano.pdf"), "utf8")).toBe("nuevo");
  });

  it("si falla la confirmación (commit) tras escribir el fichero, el fichero se borra y no hay fila", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo al confirmar'; END $$`.execute(bd.db);
    await sql`CREATE CONSTRAINT TRIGGER anx_fallo AFTER INSERT ON expedientes_legacy.tbexpedientesanexos
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(
      bd.db,
    );
    const res = await subir(EXP, "a.pdf");
    expect(res.statusCode).toBe(500);
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
  });

  it("si falla la confirmación y además falla el borrado del huérfano, el log no incluye el nombre del fichero (5.10-D106)", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo al confirmar'; END $$`.execute(bd.db);
    await sql`CREATE CONSTRAINT TRIGGER anx_fallo AFTER INSERT ON expedientes_legacy.tbexpedientesanexos
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(
      bd.db,
    );
    fallo.borrar = true;
    const res = await subir(EXP, "confidencial.pdf");
    expect(res.statusCode).toBe(500);
    const e = eventos(stderr).find((x) => x.event?.code === "anexos.fichero_huerfano");
    expect(e?.log.level).toBe("ERROR");
    expect(e?.details).toMatchObject({ expediente: EXP });
    expect(e?.details?.fichero).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain("confidencial.pdf");
  });

  it("dos filas que solo difieren en NFC/NFD: abrir y eliminar una no toca el fichero de la otra", async () => {
    const nfd = "cafe\u0301.pdf";
    const nfc = "caf\u00e9.pdf";
    const ins = async (n: string) =>
      (
        await sql<{ i: number }>`INSERT INTO expedientes_legacy.tbexpedientesanexos
          (idexpediente, nombredocumento) VALUES (${EXP}, ${n}) RETURNING iddocumento AS i`.execute(
          bd.db,
        )
      ).rows[0]?.i as number;
    const r1 = await ins(nfd);
    const r2 = await ins(nfc);
    await mkdir(carpeta(EXP), { recursive: true });
    await writeFile(join(carpeta(EXP), nfd), "NFD");
    await writeFile(join(carpeta(EXP), nfc), "NFC");
    expect((await abrir(EXP, r1)).body).toBe("NFD");
    expect((await abrir(EXP, r2)).body).toBe("NFC");
    expect((await borrar(EXP, r1)).statusCode).toBe(200);
    expect((await abrir(EXP, r2)).body).toBe("NFC");
    expect(await ficheros(EXP)).toEqual([nfc]);
  });

  it("NFC/NFD simétrico: eliminar la fila NFC deja el fichero de la NFD", async () => {
    const nfd = "cafe\u0301.pdf";
    const nfc = "caf\u00e9.pdf";
    const ins = async (n: string) =>
      (
        await sql<{ i: number }>`INSERT INTO expedientes_legacy.tbexpedientesanexos
          (idexpediente, nombredocumento) VALUES (${EXP}, ${n}) RETURNING iddocumento AS i`.execute(
          bd.db,
        )
      ).rows[0]?.i as number;
    const r1 = await ins(nfd);
    const r2 = await ins(nfc);
    await mkdir(carpeta(EXP), { recursive: true });
    await writeFile(join(carpeta(EXP), nfd), "NFD");
    await writeFile(join(carpeta(EXP), nfc), "NFC");
    expect((await borrar(EXP, r2)).statusCode).toBe(200);
    expect((await abrir(EXP, r1)).body).toBe("NFD");
    expect(await ficheros(EXP)).toEqual([nfd]);
  });

  it("una fila NFD sola, con su fichero NFC, se abre y se elimina por la clave NFC (montajes que normalizan)", async () => {
    const nfd = "cafe\u0301.pdf";
    const id = await sembrarAnexo(EXP, nfd, "solo");
    expect((await abrir(EXP, id)).body).toBe("solo");
    expect((await borrar(EXP, id)).statusCode).toBe(200);
    expect(await ficheros(EXP)).toEqual([]);
  });

  describe("nombres reservados de Windows (solo al añadir)", () => {
    const familias = ["CON", "PRN", "AUX", "NUL", "COM1", "COM9", "LPT1", "LPT9"];
    it.each(familias)("%s, con o sin extensión y en cualquier caso: 400", async (n) => {
      for (const nombre of [n, `${n}.pdf`, `${n.toLowerCase()}.txt`, `${n}.tar.zip`]) {
        const res = await subir(EXP, nombre);
        expect(res.statusCode, nombre).toBe(400);
        expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.reservado });
      }
      expect(await filas(EXP)).toEqual([]);
      expect(await ficheros(EXP)).toEqual([]);
    });
    it("COM0, COM10, CONSOLA.pdf y comunicado.pdf no son reservados", async () => {
      for (const nombre of ["COM0.pdf", "COM10.pdf", "CONSOLA.pdf", "comunicado.pdf"]) {
        expect((await subir(EXP, nombre)).statusCode, nombre).toBe(201);
      }
    });
    it("un anexo heredado con nombre reservado se abre y se elimina", async () => {
      const id = await sembrarAnexo(EXP, "aux.pdf", "x");
      expect((await abrir(EXP, id)).statusCode).toBe(200);
      expect((await borrar(EXP, id)).statusCode).toBe(200);
    });
  });

  it("si el INSERT falla, se deshace y no queda fichero", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER anx_fallo BEFORE INSERT ON expedientes_legacy.tbexpedientesanexos
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(bd.db);
    const res = await subir(EXP, "a.pdf");
    expect(res.statusCode).toBe(500);
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
    // El cuerpo se recibe antes que la fila: la carpeta puede existir, pero sin ficheros ni temporales (arriba).
  });

  it("si el INSERT falla, un fichero sin fila que ya estuviera ahí no se toca", async () => {
    await mkdir(carpeta(EXP), { recursive: true });
    await writeFile(join(carpeta(EXP), "huerfano.pdf"), "huérfano");
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER anx_fallo BEFORE INSERT ON expedientes_legacy.tbexpedientesanexos
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(bd.db);
    expect((await subir(EXP, "huerfano.pdf", "nuevo")).statusCode).toBe(500);
    expect(await readFile(join(carpeta(EXP), "huerfano.pdf"), "utf8")).toBe("huérfano");
  });

  it("si no se puede guardar el fichero, 502 y no hay fila", async () => {
    fallo.guardar = true;
    const res = await subir(EXP, "a.pdf");
    expect(res.statusCode, res.body).toBe(502);
    expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.noGuardado });
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
  });

  it("supera el tamaño máximo: 413 y no queda nada; justo el máximo vale", async () => {
    const grande = await subir(EXP, "grande.pdf", Buffer.alloc(MAX_BYTES + 1));
    expect(grande.statusCode, grande.body).toBe(413);
    expect(grande.json()).toEqual({ error: MENSAJES_ANEXOS.demasiadoGrande(MAX_BYTES) });
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
    expect((await subir(EXP, "justo.pdf", Buffer.alloc(MAX_BYTES))).statusCode).toBe(201);
  });

  it("expediente inexistente 404, id no válido 400", async () => {
    const res = await subir(99999, "a.pdf");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Expediente no encontrado." });
    expect((await subir("abc", "a.pdf")).statusCode).toBe(400);
    expect(await ficheros(99999)).toEqual([]);
  });

  it("un cuerpo que no es application/octet-stream, o sin Content-Type, da 415 con el mensaje del proyecto", async () => {
    const json = await app.inject({
      method: "POST",
      url: `${url(EXP)}?nombre=a.pdf`,
      headers: { ...cookie, "content-type": "application/json" },
      payload: { a: 1 },
    });
    expect(json.statusCode).toBe(415);
    expect(json.json()).toEqual({ error: MENSAJES_ANEXOS.tipoNoAdmitido });
    const sin = await app.inject({
      method: "POST",
      url: `${url(EXP)}?nombre=a.pdf`,
      headers: { ...cookie },
      payload: Buffer.from("x"),
    });
    expect(sin.statusCode).toBe(415);
    expect(sin.json()).toEqual({ error: MENSAJES_ANEXOS.tipoNoAdmitido });
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
  });
  it("el parser application/octet-stream de anexos no se filtra a otras rutas (5.9)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/expedientes",
      headers: { ...cookie, "content-type": "application/octet-stream" },
      payload: Buffer.from("no-es-json"),
    });
    expect(res.statusCode).toBe(415);
  });
});

describe("listar", () => {
  it("devuelve los anexos por iddocumento y si hay almacén configurado; cualquier perfil", async () => {
    const a = await sembrarAnexo(EXP, "b.pdf");
    const b = await sembrarAnexo(EXP, "a.pdf");
    await sembrarAnexo(OTRO, "otro.pdf");
    for (const email of [TRAMITADORA, CONSULTA]) {
      const res = await listar(EXP, await sesionDe(app, email));
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({
        almacen: true,
        anexos: [
          { id: a, nombre: "b.pdf" },
          { id: b, nombre: "a.pdf" },
        ],
      });
    }
    expect((await listar(VACIO)).json()).toEqual({ almacen: true, anexos: [] });
  });

  it("expediente inexistente 404; sin sesión 401", async () => {
    expect((await listar(99999)).statusCode).toBe(404);
    expect((await listar(EXP, {})).statusCode).toBe(401);
  });
});

describe("abrir (AbrirEnLocal)", () => {
  it("entrega el fichero como adjunto con su nombre, sin que el navegador lo interprete", async () => {
    const id = await sembrarAnexo(EXP, "acta.pdf", "contenido del acta");
    const res = await abrir(EXP, id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).toBe("contenido del acta");
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="acta.pdf"; filename*=UTF-8''acta.pdf`,
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(res.headers["content-length"]).toBe(String("contenido del acta".length));
  });

  it("un nombre con tildes, eñes y espacios sale con RFC 5987 y una alternativa ASCII", async () => {
    const id = await sembrarAnexo(EXP, "Informe año ñandú (v2).pdf", "ñ");
    const res = await abrir(EXP, id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.rawPayload.toString("utf8")).toBe("ñ");
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="Informe a_o _and_ (v2).pdf"; filename*=UTF-8''Informe%20a%C3%B1o%20%C3%B1and%C3%BA%20%28v2%29.pdf`,
    );
  });

  it("un nombre con comillas o porcentajes no rompe la cabecera", async () => {
    const id = await sembrarAnexo(EXP, "a%b'c.pdf", "x");
    const res = await abrir(EXP, id);
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="a_b'c.pdf"; filename*=UTF-8''a%25b%27c.pdf`,
    );
  });

  it("también lo abre un perfil de consulta (técnico)", async () => {
    const id = await sembrarAnexo(EXP, "acta.pdf", "x");
    expect((await abrir(EXP, id, await sesionDe(app, CONSULTA))).statusCode).toBe(200);
  });

  it("un anexo ya existente con una extensión que no está en la lista se abre igual", async () => {
    const id = await sembrarAnexo(EXP, "viejo.dwx", "heredado");
    const res = await abrir(EXP, id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).toBe("heredado");
  });

  it("el anexo de otro expediente, uno inexistente o un id no válido: 404 / 400", async () => {
    const ajeno = await sembrarAnexo(OTRO, "ajeno.pdf");
    const res = await abrir(EXP, ajeno);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.noEncontrado });
    expect((await abrir(EXP, 987654)).statusCode).toBe(404);
    expect((await abrir(EXP, "x")).statusCode).toBe(400);
    expect((await abrir(99999, ajeno)).statusCode).toBe(404);
  });

  it("la fila existe y el fichero no: 404 con el mensaje del Access", async () => {
    const id = await sembrarAnexo(EXP, "falta.pdf", null);
    const res = await abrir(EXP, id);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.ficheroNoAccesible });
  });

  it("si no se puede leer el almacén: 502 y queda en el registro, no pasa por un fichero que falta", async () => {
    const id = await sembrarAnexo(EXP, "acta.pdf");
    fallo.leer = true;
    try {
      const res = await abrir(EXP, id);
      expect([res.statusCode, res.json()]).toEqual([
        502,
        { error: MENSAJES_ANEXOS.ficheroNoAccesible },
      ]);
    } finally {
      fallo.leer = false;
    }
    const linea = stderr.map((l) => JSON.parse(l)).find((l) => l.event.action === "app.log");
    expect(linea).toMatchObject({
      message: "no se pudo leer un anexo",
      details: { expediente: EXP, documento: id },
    });
    expect(stderr.join("")).not.toContain("acta.pdf");
    expect((await abrir(EXP, id)).statusCode).toBe(200);
  });

  it("sin sesión 401", async () => {
    const id = await sembrarAnexo(EXP, "acta.pdf");
    expect((await abrir(EXP, id, {})).statusCode).toBe(401);
  });
});

describe("eliminar (EliminarAnexo)", () => {
  it("borra la fila y el fichero, registra el último cambio y no avisa a E2E", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    const otro = await sembrarAnexo(EXP, "b.pdf");
    const res = await borrar(EXP, id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id, nombre: "a.pdf" });
    expect((await filas(EXP)).map((f) => f.iddocumento)).toEqual([otro]);
    expect(await ficheros(EXP)).toEqual(["b.pdf"]);
    expect(await ultimoCambio()).toEqual([
      { idexpediente: EXP, idusuariocambio: TRAMITADORA1_ID.lanzadera },
    ]);
    expect(await fechaUltimoCambio(EXP)).toBe("2026-12-14 11:00:00");
    expect(avisos).toEqual([]);
  });

  it("si el fichero ya no está, borra la fila y responde 200", async () => {
    const id = await sembrarAnexo(EXP, "falta.pdf", null);
    expect((await borrar(EXP, id)).statusCode).toBe(200);
    expect(await filas(EXP)).toEqual([]);
  });

  it("si el fichero no se puede borrar tras confirmar, 200, la fila se va y el huérfano queda en el log sin nombre de fichero (5.10-D106)", async () => {
    const id = await sembrarAnexo(EXP, "Informe año.pdf");
    fallo.borrar = true;
    const res = await borrar(EXP, id);
    expect(res.statusCode, res.body).toBe(200);
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual(["Informe año.pdf"]);
    expect(await ultimoCambio()).toHaveLength(1);
    const e = eventos(stderr).find((x) => x.event?.code === "anexos.fichero_huerfano");
    expect(e?.log.level).toBe("ERROR");
    expect(e?.details).toMatchObject({ documento: id, expediente: EXP });
    expect(e?.details?.fichero).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain("Informe año.pdf");
    const auditoria = eventos(stdout.concat(stderr)).find(
      (x) => x.event?.action === "anexo.delete" && x.event?.outcome === "failure",
    );
    expect(auditoria).toBeUndefined();
  });

  it("un técnico no puede: 403 con el literal del Access y no cambia nada", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    const res = await borrar(EXP, id, await sesionDe(app, CONSULTA));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Operacion no autorizada" });
    expect(await filas(EXP)).toHaveLength(1);
    expect(await ficheros(EXP)).toEqual(["a.pdf"]);
    expect(await ultimoCambio()).toEqual([]);
  });

  it("el anexo de otro expediente o inexistente: 404 y no borra nada", async () => {
    const ajeno = await sembrarAnexo(OTRO, "ajeno.pdf");
    expect((await borrar(EXP, ajeno)).statusCode).toBe(404);
    expect((await borrar(EXP, 987654)).statusCode).toBe(404);
    expect((await borrar(EXP, "x")).statusCode).toBe(400);
    expect(await filas(OTRO)).toHaveLength(1);
    expect(await ficheros(OTRO)).toEqual(["ajeno.pdf"]);
    expect(await ultimoCambio()).toEqual([]);
  });

  it("un anexo con una extensión fuera de la lista se puede eliminar", async () => {
    const id = await sembrarAnexo(EXP, "viejo.dwx");
    expect((await borrar(EXP, id)).statusCode).toBe(200);
    expect(await ficheros(EXP)).toEqual([]);
  });

  it("si la base falla al borrar la fila, no se toca el fichero", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER anx_fallo BEFORE DELETE ON expedientes_legacy.tbexpedientesanexos
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(bd.db);
    expect((await borrar(EXP, id)).statusCode).toBe(500);
    expect(await filas(EXP)).toHaveLength(1);
    expect(await ficheros(EXP)).toEqual(["a.pdf"]);
  });
});

describe("permisos y suplantación", () => {
  it("un técnico no puede añadir: 403, sin fila ni fichero", async () => {
    const res = await subir(EXP, "a.pdf", "x", await sesionDe(app, CONSULTA));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.soloPerfil });
    expect(await filas(EXP)).toEqual([]);
    expect(await ficheros(EXP)).toEqual([]);
  });

  it("sin sesión 401 al añadir y al eliminar", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    const origen = { "sec-fetch-site": "same-origin" };
    expect((await subir(EXP, "b.pdf", "x", origen)).statusCode).toBe(401);
    expect((await borrar(EXP, id, origen)).statusCode).toBe(401);
    expect(await filas(EXP)).toHaveLength(1);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: TRAMITADORA1_ID.id, motivo: "Revisar una ficha", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir una ficha" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe (403 de solo lectura) pero sí abre y lista", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    const headers = await suplantar("ver");
    expect((await subir(EXP, "b.pdf", "x", headers)).statusCode).toBe(403);
    const baja = await borrar(EXP, id, headers);
    expect(baja.statusCode).toBe(403);
    expect(baja.json().error).toMatch(/^Solo lectura/);
    expect(await filas(EXP)).toHaveLength(1);
    expect(await ficheros(EXP)).toEqual(["a.pdf"]);
    expect((await abrir(EXP, id, headers)).statusCode).toBe(200);
    expect((await listar(EXP, headers)).statusCode).toBe(200);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, añade y elimina a nombre del sujeto", async () => {
    const id = await sembrarAnexo(EXP, "a.pdf");
    const headers = await suplantar("actuar");
    expect((await subir(EXP, "b.pdf", "x", headers)).statusCode).toBe(428);
    expect((await borrar(EXP, id, headers)).statusCode).toBe(428);
    expect(await filas(EXP)).toHaveLength(1);
    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    expect((await subir(EXP, "b.pdf", "x", confirmado)).statusCode).toBe(201);
    expect(await ultimoCambio()).toEqual([]);
    expect((await borrar(EXP, id, confirmado)).statusCode).toBe(200);
    expect(await ultimoCambio()).toEqual([
      { idexpediente: EXP, idusuariocambio: TRAMITADORA1_ID.lanzadera },
    ]);
  });
});

describe("sin almacén configurado", () => {
  it("lista con almacen=false; añadir, abrir y eliminar dan 503 y no tocan la base", async () => {
    await app.close();
    app = await crearApp(false);
    cookie = await sesionDe(app, TRAMITADORA);
    const id = await sembrarAnexo(EXP, "a.pdf", null);
    expect((await listar(EXP)).json()).toEqual({
      almacen: false,
      anexos: [{ id, nombre: "a.pdf" }],
    });
    for (const res of [await subir(EXP, "b.pdf"), await abrir(EXP, id), await borrar(EXP, id)]) {
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.sinAlmacen });
    }
    expect(await filas(EXP)).toHaveLength(1);
    expect(await ultimoCambio()).toEqual([]);
  });
});

describe("lo que ya existía sigue igual", () => {
  it("la ficha y las demás rutas del expediente responden como antes", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/expedientes/${EXP}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().id).toBe(EXP);
    expect(Object.keys(res.json())).not.toContain("anexos");
  });
});

describe("recepción del cuerpo antes de la transacción", () => {
  it("una subida a medias no retiene el bloqueo de la fila ni una conexión: otras peticiones del mismo expediente terminan entretanto", async () => {
    const lenta = await abrirSubida(EXP, "lenta.pdf");
    await lenta.escribir("primera parte, ");
    await esperar(async () => (await temporales(EXP)).length === 1, "llega al temporal");
    expect(await bloqueoLibre(EXP), "la fila del expediente sigue bloqueada").toBe(true);
    expect(await sesionesInactivas(), "hay una transacción abierta esperando el cuerpo").toBe(0);
    const otra = await en(
      5_000,
      subir(EXP, "otra.pdf", "otra"),
      "otra subida del mismo expediente",
    );
    expect(otra.statusCode, otra.body).toBe(201);
    const id = await sembrarAnexo(EXP, "para-borrar.pdf");
    expect((await en(5_000, borrar(EXP, id), "eliminar un anexo")).statusCode).toBe(200);

    lenta.terminar("y el final");
    expect(await lenta.respuesta).toMatchObject({ estado: 201 });
    expect(await readFile(join(carpeta(EXP), "lenta.pdf"), "utf8")).toBe(
      "primera parte, y el final",
    );
    expect(await ficheros(EXP)).toEqual(["lenta.pdf", "otra.pdf"]);
  });

  it("más subidas a medias que conexiones tiene el pool no la agotan: el expediente se sigue sirviendo", async () => {
    const nombres = Array.from({ length: 12 }, (_, i) => `parcial${i}.pdf`);
    const abiertas = await Promise.all(nombres.map((n) => abrirSubida(EXP, n)));
    await Promise.all(abiertas.map((s, i) => s.escribir(`trozo ${i}`)));
    await esperar(async () => (await temporales(EXP)).length === 12, "los doce temporales");
    const lista = await en(5_000, listar(EXP), "listar los anexos");
    expect(lista.statusCode, lista.body).toBe(200);
    for (const s of abiertas) s.terminar("!");
    for (const s of abiertas) {
      expect(await en(10_000, s.respuesta, "terminar")).toMatchObject({ estado: 201 });
    }
    expect(await ficheros(EXP)).toEqual([...nombres].sort());
    expect(await filas(EXP)).toHaveLength(12);
  });

  it("dos subidas simultáneas del mismo nombre: una gana (201), la otra 409, y lo guardado es lo de la ganadora", async () => {
    const a = await abrirSubida(EXP, "misma.pdf");
    const b = await abrirSubida(EXP, "misma.pdf");
    await a.escribir("AAAA");
    await b.escribir("BBBB");
    await esperar(async () => (await temporales(EXP)).length === 2, "los dos temporales");
    a.terminar("-a");
    b.terminar("-b");
    const [ra, rb] = await Promise.all([a.respuesta, b.respuesta]);
    expect([ra.estado, rb.estado].sort()).toEqual([201, 409]);
    expect(JSON.parse((ra.estado === 409 ? ra : rb).cuerpo)).toEqual({
      error: MENSAJES_ANEXOS.repetido,
    });
    expect(await readFile(join(carpeta(EXP), "misma.pdf"), "utf8")).toBe(
      ra.estado === 201 ? "AAAA-a" : "BBBB-b",
    );
    expect(await ficheros(EXP)).toEqual(["misma.pdf"]);
    expect(await filas(EXP)).toHaveLength(1);
  });

  describe("las negativas que se dan antes de leer el cuerpo siguen dándose antes de recibirlo", () => {
    const casos: [string, () => Promise<Subida>, number, string][] = [
      [
        "expediente inexistente",
        () => abrirSubida(99999, "a.pdf", { longitud: 1000 }),
        404,
        "Expediente no encontrado.",
      ],
      [
        "nombre repetido",
        async () => {
          await sembrarAnexo(EXP, "ya.pdf", null);
          return abrirSubida(EXP, "YA.pdf", { longitud: 1000 });
        },
        409,
        MENSAJES_ANEXOS.repetido,
      ],
      [
        "perfil sin permiso",
        async () =>
          abrirSubida(EXP, "a.pdf", { longitud: 1000, headers: await sesionDe(app, CONSULTA) }),
        403,
        MENSAJES_ANEXOS.soloPerfil,
      ],
      [
        "nombre no válido",
        () => abrirSubida(EXP, "a.exe", { longitud: 1000 }),
        400,
        MENSAJES_ANEXOS.extension,
      ],
      [
        "tamaño declarado excesivo",
        () => abrirSubida(EXP, "a.pdf", { longitud: MAX_BYTES + 1 }),
        413,
        MENSAJES_ANEXOS.demasiadoGrande(MAX_BYTES),
      ],
    ];
    it.each(casos)(
      "%s: responde sin que llegue el cuerpo y sin tocar el almacén",
      async (_titulo, abrir, estado, mensaje) => {
        const subida = await abrir();
        const res = await en(5_000, subida.respuesta, "la respuesta, sin haber mandado el cuerpo");
        expect(res.estado).toBe(estado);
        expect(JSON.parse(res.cuerpo)).toEqual({ error: mensaje });
        expect(await readdir(raiz)).toEqual([]);
      },
    );
  });

  describe("lo que cambia entre la comprobación previa y la transacción se vuelve a comprobar", () => {
    it("otro front añade el mismo nombre mientras llega el cuerpo: 409, sin tocar su fichero y sin temporal", async () => {
      const lenta = await abrirSubida(EXP, "carrera.pdf");
      await lenta.escribir("MIO");
      await esperar(async () => (await temporales(EXP)).length === 1, "llega al temporal");
      await en(
        3_000,
        sembrarAnexo(EXP, "carrera.pdf", "AJENO"),
        "otro front añade el mismo nombre",
      );
      lenta.terminar("-tarde");
      const res = await lenta.respuesta;
      expect(res.estado).toBe(409);
      expect(JSON.parse(res.cuerpo)).toEqual({ error: MENSAJES_ANEXOS.repetido });
      expect(await ficheros(EXP)).toEqual(["carrera.pdf"]);
      expect(await readFile(join(carpeta(EXP), "carrera.pdf"), "utf8")).toBe("AJENO");
      expect(await filas(EXP)).toHaveLength(1);
    });

    it("el expediente desaparece mientras llega el cuerpo: 404, sin fila, fichero ni temporal", async () => {
      const lenta = await abrirSubida(VACIO, "tarde.pdf");
      await lenta.escribir("MIO");
      await esperar(async () => (await temporales(VACIO)).length === 1, "llega al temporal");
      await en(
        3_000,
        sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${VACIO}`.execute(
          bd.db,
        ),
        "borrar el expediente",
      );
      lenta.terminar("-tarde");
      const res = await lenta.respuesta;
      expect(res.estado).toBe(404);
      expect(await filas(VACIO)).toEqual([]);
      expect(await ficheros(VACIO)).toEqual([]);
    });
  });

  describe("cualquier fallo deja sin fila, sin fichero y sin temporal, y con lo anterior en su sitio", () => {
    const sinRastro = async () => {
      expect(await filas(EXP)).toEqual([]);
      expect(await temporales(EXP)).toEqual([]);
      expect(await bloqueoLibre(EXP)).toBe(true);
      expect(await sesionesInactivas()).toBe(0);
    };
    const liberado = async () => (await bloqueoLibre(EXP)) && (await sesionesInactivas()) === 0;

    it("el cliente se desconecta a mitad del cuerpo", async () => {
      const lenta = await abrirSubida(EXP, "cortada.pdf");
      await lenta.escribir("a medias");
      await esperar(async () => (await temporales(EXP)).length === 1, "llega al temporal");
      lenta.cortar();
      await esperar(async () => (await temporales(EXP)).length === 0, "se retira el temporal");
      await esperar(liberado, "se libera todo");
      await sinRastro();
      expect(await ficheros(EXP)).toEqual([]);
    });

    it("el cuerpo supera el máximo sin haberlo declarado: se abandona (413 en la auditoría) y lo anterior sigue ahí", async () => {
      await mkdir(carpeta(EXP), { recursive: true });
      await writeFile(join(carpeta(EXP), "huerfano.pdf"), "huérfano");
      // Sin Content-Length (por trozos): solo el límite del flujo puede pararla.
      const grande = await abrirSubida(EXP, "huerfano.pdf");
      await grande.escribir(Buffer.alloc(600));
      await esperar(async () => (await temporales(EXP)).length === 1, "llega al temporal");
      await grande.escribir(Buffer.alloc(600)).catch(() => undefined);
      expect((await esperarAuditoriaDeFallo()).details).toMatchObject({ status_code: 413 });
      await esperar(async () => (await temporales(EXP)).length === 0, "se retira el temporal");
      await esperar(liberado, "se libera todo");
      await sinRastro();
      expect(await ficheros(EXP)).toEqual(["huerfano.pdf"]);
      expect(await readFile(join(carpeta(EXP), "huerfano.pdf"), "utf8")).toBe("huérfano");
    });

    it("falla el renombrado final: 502, y el fichero sin fila que ya estaba no se toca", async () => {
      await mkdir(carpeta(EXP), { recursive: true });
      await writeFile(join(carpeta(EXP), "huerfano.pdf"), "huérfano");
      fallo.confirmar = true;
      const res = await subir(EXP, "huerfano.pdf", "nuevo");
      expect(res.statusCode, res.body).toBe(502);
      expect(res.json()).toEqual({ error: MENSAJES_ANEXOS.noGuardado });
      await sinRastro();
      expect(await ficheros(EXP)).toEqual(["huerfano.pdf"]);
      expect(await readFile(join(carpeta(EXP), "huerfano.pdf"), "utf8")).toBe("huérfano");
    });

    it("falla el INSERT con el cuerpo ya recibido: 500, sin temporal", async () => {
      await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.anx_fallo() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
      await sql`CREATE TRIGGER anx_fallo BEFORE INSERT ON expedientes_legacy.tbexpedientesanexos
        FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.anx_fallo()`.execute(bd.db);
      expect((await subir(EXP, "a.pdf")).statusCode).toBe(500);
      await sinRastro();
      expect(await ficheros(EXP)).toEqual([]);
    });

    it("falla la confirmación después del renombrado: el fichero se retira con el expediente bloqueado, para no borrar el de otra subida", async () => {
      await fallarAlConfirmar();
      let bloqueadoAlBorrar: boolean | undefined;
      fallo.alBorrar = async () => {
        bloqueadoAlBorrar = !(await bloqueoLibre(EXP));
      };
      expect((await subir(EXP, "a.pdf")).statusCode).toBe(500);
      expect(bloqueadoAlBorrar).toBe(true);
      await sinRastro();
      expect(await ficheros(EXP)).toEqual([]);
    });
  });

  describe("una subida que no manda nada no se queda esperando para siempre", () => {
    it("la ruta pide un plazo sin datos finito y suficiente para una línea lenta", async () => {
      expect((await subir(EXP, "a.pdf")).statusCode).toBe(201);
      expect(recibidas).toHaveLength(1);
      expect(recibidas[0]).toMatchObject({ sobrescribir: true, maxBytes: MAX_BYTES });
      expect(recibidas[0]?.sinDatosMs).toBeGreaterThanOrEqual(10_000);
      expect(recibidas[0]?.sinDatosMs).toBeLessThanOrEqual(300_000);
    });

    it("pasado el plazo sin recibir nada se abandona: sin fila, sin temporal y con todo liberado", async () => {
      fallo.sinDatosMs = 300;
      const parada = await abrirSubida(EXP, "parada.pdf");
      await parada.escribir("y no sigo");
      await esperar(async () => (await temporales(EXP)).length === 1, "llega al temporal");
      await esperar(async () => (await temporales(EXP)).length === 0, "se abandona la subida");
      await esperar(
        async () => (await bloqueoLibre(EXP)) && (await sesionesInactivas()) === 0,
        "se libera todo",
      );
      expect(await filas(EXP)).toEqual([]);
      expect(await ficheros(EXP)).toEqual([]);
      expect((await esperarAuditoriaDeFallo()).details).toMatchObject({ status_code: 408 });
    });

    it("una subida lenta pero continua no se corta", async () => {
      fallo.sinDatosMs = 400;
      const lenta = await abrirSubida(EXP, "lenta.pdf");
      for (const trozo of ["a", "b", "c", "d", "e"]) {
        await lenta.escribir(trozo);
        await new Promise((r) => setTimeout(r, 150));
      }
      lenta.terminar();
      expect(await lenta.respuesta).toMatchObject({ estado: 201 });
      expect(await readFile(join(carpeta(EXP), "lenta.pdf"), "utf8")).toBe("abcde");
    });
  });
});
