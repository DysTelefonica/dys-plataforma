import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { FichaNc } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "../ayudas.js";
import { enOrden } from "./orden.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Metodo = "GET" | "POST" | "PUT" | "DELETE";
type Quien = { sub?: string; permiso?: string; suplantacion?: object };
type Id = number | string;

/** Todo lo que se registra: nunca puede llevar títulos, nombres de fichero ni rutas. */
const lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  stdout: sink,
  stderr: sink,
});
const callado = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let raiz: string;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  raiz = await mkdtemp(join(tmpdir(), "nc-escritura-"));
  app = await buildApp(
    loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ANEXOS_FS_RAIZ: raiz }),
    { logger, db: createDb<Database>(bd.url, callado) },
  );
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
  if (raiz) await rm(raiz, { recursive: true });
});
beforeEach(() => {
  lineas.length = 0;
});

const cabeceras = async ({
  sub = "3",
  permiso = "EsUsuarioCalidad",
  suplantacion,
}: Quien = {}) => ({
  [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
  "sec-fetch-site": "same-origin",
  "x-confirmar-actuar": "1",
});
const llamar = async (method: Metodo, url: string, payload?: object, quien?: Quien) => {
  const headers = await cabeceras(quien);
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const mandar = async (
  method: "POST" | "PUT",
  url: string,
  campos: Record<string, string | File>,
  quien?: Quien,
) => {
  const { headers, payload } = await formulario(campos);
  const todas = { ...(await cabeceras(quien)), ...headers };
  const res = await app.inject({ method, url, headers: todas, payload });
  return { estado: res.statusCode, cuerpo: res.json() };
};
/** Todos los bytes posibles, y los finales de línea que un formulario podría estropear. */
const BYTES = Buffer.concat([
  Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  Buffer.from("\r\n--fin\n\r"),
]);
const pdf = (nombre = "Informe Prueba.pdf", bytes = BYTES) => new File([bytes], nombre);
const anadir = (nc: Id, titulo: string, fichero: File | string = pdf(), quien?: Quien) =>
  mandar("POST", `/api/nc-proyecto/${nc}/documentos`, { titulo, fichero }, quien);
const anadirATarea = (nc: Id, tarea: Id, titulo: string, fichero: File | string = pdf()) =>
  mandar("POST", `/api/nc-proyecto/${nc}/tareas/${tarea}/documentos`, { titulo, fichero });
const renombrar = (nc: Id, documento: Id, base: string, titulo: string, quien?: Quien) =>
  llamar("PUT", `/api/nc-proyecto/${nc}/documentos/${documento}`, { base, titulo }, quien);
const eliminar = (nc: Id, documento: Id, base: string, quien?: Quien) =>
  llamar("DELETE", `/api/nc-proyecto/${nc}/documentos/${documento}`, { base }, quien);

const insertar = async (tabla: string, clave: string, fila: Fila): Promise<number> => {
  const nueva = await db
    .withTables<Record<string, Fila>>()
    .insertInto(`noconformidades_legacy.${tabla}`)
    .values(fila)
    .returning(clave)
    .executeTakeFirstOrThrow();
  return Number(nueva[clave]);
};
let siguiente = 500;
const nuevaNc = async (cambios: Fila = {}) => {
  const codigo = `NC0${siguiente++}`;
  const id = await insertar("tbnoconformidades", "idnoconformidad", {
    codigonoconformidad: codigo,
    idexpediente: 1,
    expediente: "EXP-PRUEBA-01",
    descripcion: "Descripción",
    causayanalisraiz: "Causa",
    idtipo: 1,
    entidadresponsable: "Telefónica",
    detectadopor: "Cliente",
    responsabletelefonica: "prueba01",
    requierecontroleficacia: "No",
    estado: "ENEJECUCION",
    cerrada: "No",
    ...cambios,
  });
  return { id, codigo };
};
const TERMINADA = { fechafinreal: "2026-02-12", estado: "FINALIZADA" };
const conTarea = async (enNc: Fila = {}, enTarea: Fila = {}) => {
  const nc = await nuevaNc(enNc);
  const accion = await insertar("tbncaccioncorrectivas", "idaccioncorrectiva", {
    idnoconformidad: nc.id,
    naccion: 1,
    accioncorrectiva: "Acción",
    responsable: "prueba01",
  });
  const tarea = await insertar("tbncaccionesrealizadas", "idaccionrealizada", {
    idaccioncorrectiva: accion,
    naccion: 1,
    accionrealizada: "Tarea",
    fechainicio: "2026-02-03",
    fechafinprevista: "2099-02-10",
    estado: "ACTIVA",
    notas: "Nota",
    responsable: "prueba01",
    ...enTarea,
  });
  return { ...nc, accion, tarea };
};
/** Un documento como los que deja el Access; con `contenido`, también su fichero. */
const delAccess = async (fila: Fila, contenido?: string) => {
  const id = await insertar("tbncdocumentos", "iddocumento", { documento: "Antiguo", ...fila });
  if (contenido !== undefined) await writeFile(join(raiz, String(fila.nombreanexo)), contenido);
  return id;
};

const TABLAS = [
  "tbnoconformidades",
  "tbncaccioncorrectivas",
  "tbncaccionesrealizadas",
  "tbreplanificacionesproyecto",
  "tbncdocumentos",
  "tbdocumentosauditorias",
  "tblog",
];
const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
const enCarpeta = async () => (await readdir(raiz)).toSorted();
/** Todo lo guardado, y los nombres de la carpeta: sin temporales ni restos. */
const todo = async () => ({
  tablas: Object.fromEntries(await Promise.all(TABLAS.map(async (t) => [t, await filas(t)]))),
  carpeta: await enCarpeta(),
});
const documento = async (id: number) =>
  (await filas("tbncdocumentos")).find((d) => d.iddocumento === id);
const historial = async (columna: "idnc" | "idar", id: number) =>
  (await filas("tblog"))
    .filter((l) => l[columna] === id)
    .toSorted((a, b) => Number(a.idlog) - Number(b.idlog));
const contenidoDe = (nombre: unknown) => readFile(join(raiz, String(nombre)));

const seRechaza = async (peticion: () => ReturnType<typeof llamar>, estado: number, c: object) => {
  const antes = await todo();
  expect(await peticion()).toEqual({ estado, cuerpo: c });
  expect(await todo()).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});
const repetido = (donde: string) => `Ya hay otro documento con ese título ${donde}`;
const NO_EXISTE = { error: "No existe o ya no está." };
const EXTENSION = expect.stringMatching(/^Ese tipo de fichero no se admite\. Se admiten: pdf, /);
const NO_GUARDADO = { error: "No se ha podido guardar el fichero. No se ha cambiado nada." };
const FECHA_Y_HORA = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

/** Con el histórico fallando en ese título. */
const conHistorialRoto = async (titulo: string, hacer: () => Promise<unknown>) => {
  await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
    CHECK (titulo <> ${sql.lit(titulo)}) NOT VALID`.execute(db);
  try {
    await hacer();
  } finally {
    await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
  }
};
/** Con la confirmación fallando si se ha añadido un documento: todo lo anterior va bien. */
const conConfirmacionRota = async (hacer: () => Promise<unknown>) => {
  await sql`CREATE FUNCTION public.falla() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$`.execute(db);
  await sql`CREATE CONSTRAINT TRIGGER falla AFTER INSERT ON noconformidades_legacy.tbncdocumentos
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.falla()`.execute(db);
  try {
    await hacer();
  } finally {
    await sql`DROP TRIGGER falla ON noconformidades_legacy.tbncdocumentos`.execute(db);
    await sql`DROP FUNCTION public.falla()`.execute(db);
  }
};
/** El identificador que va a tener el próximo documento. */
const proximo = async () => {
  const { rows } = await sql<{ n: string }>`SELECT nextval(
    pg_get_serial_sequence('noconformidades_legacy.tbncdocumentos', 'iddocumento')) AS n`.execute(
    db,
  );
  return Number(rows[0]?.n) + 1;
};
/** Lanza la petición con algo sin confirmar y lo confirma cuando ella ya espera. */
const mientras = async (
  sinConfirmar: (trx: Transaction<Database>) => Promise<unknown>,
  peticion: () => ReturnType<typeof llamar>,
) => {
  const { lanzada } = await db.transaction().execute(async (trx) => {
    await sinConfirmar(trx);
    const lanzada = peticion();
    await expect
      .poll(
        async () =>
          (
            await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db)
          ).rows[0]?.n,
        { timeout: 20_000 },
      )
      .toBe(1);
    return { lanzada };
  });
  return lanzada;
};

describe("añadir un documento", () => {
  it("a una NC: la fila, el fichero byte a byte, su descarga y su histórico, y nada más", async () => {
    const { id, codigo } = await nuevaNc();
    const antes = await todo();
    const { estado, cuerpo } = await anadir(id, "  Título de prueba ", pdf("Año 1.v2.PDF"));
    const archivo = `${codigo}_w${cuerpo.id}.PDF`;
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: { id: expect.any(Number), titulo: "Título de prueba", archivo },
    });
    expect(await documento(cuerpo.id)).toEqual({
      iddocumento: cuerpo.id,
      idnoconformidad: id,
      documento: "Título de prueba",
      nombreanexo: archivo,
      idaccionrealizada: null,
      idnoconformidadresultante: id,
    });
    expect((await contenidoDe(archivo)).equals(BYTES)).toBe(true);
    const descarga = await app.inject({
      url: `/api/nc-proyecto/documentos/${cuerpo.id}`,
      headers: await cabeceras(),
    });
    expect([descarga.statusCode, descarga.rawPayload.equals(BYTES)]).toEqual([200, true]);
    expect(await historial("idnc", id)).toEqual([
      {
        idlog: expect.any(Number),
        idnc: id,
        idac: null,
        idar: null,
        usuario: "prueba03",
        fecha: FECHA_Y_HORA,
        titulo: "Alta de Documento de NC de Proyecto",
        linea: null,
      },
    ]);
    const despues = await todo();
    expect(despues.carpeta).toEqual([...antes.carpeta, archivo].toSorted());
    for (const tabla of TABLAS) {
      const mas = ["tbncdocumentos", "tblog"].includes(tabla) ? 1 : 0;
      expect(despues.tablas[tabla], tabla).toHaveLength(antes.tablas[tabla].length + mas);
      expect(despues.tablas[tabla], tabla).toEqual(expect.arrayContaining(antes.tablas[tabla]));
    }
    expect(lineas.length).toBeGreaterThan(0);
    expect(lineas.join("")).not.toMatch(/Título de prueba|Año 1|_w\d/);
  });

  it("a una tarea: lleva su identificador con cuatro cifras y queda en su histórico", async () => {
    const { id, codigo, tarea } = await conTarea();
    const { estado, cuerpo } = await anadirATarea(id, tarea, "De la tarea");
    const archivo = `${codigo}_AR${String(tarea).padStart(4, "0")}_w${cuerpo.id}.pdf`;
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: { id: expect.any(Number), titulo: "De la tarea", archivo },
    });
    expect(await documento(cuerpo.id)).toMatchObject({
      idnoconformidad: null,
      idaccionrealizada: tarea,
      idnoconformidadresultante: id,
      nombreanexo: archivo,
    });
    expect((await contenidoDe(archivo)).equals(BYTES)).toBe(true);
    expect(await historial("idar", tarea)).toMatchObject([
      { titulo: "Alta de Documento de AR de Proyecto", idnc: null },
    ]);
    const ficha: FichaNc = (await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo;
    expect(ficha.acciones[0]?.tareas[0]?.documentos).toEqual([cuerpo]);
    expect(ficha.documentos).toEqual([cuerpo]);
  });

  it("a una cerrada, sí, y sigue cerrada; uno vacío vale, como en Expedientes", async () => {
    const { id } = await conTarea({ estado: "Cerrada", cerrada: "Sí" }, TERMINADA);
    const { estado, cuerpo } = await anadir(id, "Vacío", pdf("vacio.txt", Buffer.alloc(0)));
    expect(estado).toBe(201);
    expect(await contenidoDe(cuerpo.archivo)).toHaveLength(0);
    const nc = (await filas("tbnoconformidades")).find((n) => n.idnoconformidad === id);
    expect(nc).toMatchObject({ estado: "Cerrada" });
  });

  it("firma quien actúa de verdad", async () => {
    const { id } = await nuevaNc();
    const suplantacion = {
      actor_id_lanzadera: "4",
      actor_nombre: "Persona Prueba04",
      modo: "actuar",
    };
    expect((await anadir(id, "Uno", pdf(), { suplantacion })).estado).toBe(201);
    expect(await historial("idnc", id)).toMatchObject([{ usuario: "prueba04" }]);
  });

  it("lo que falta o no vale se dice todo a la vez", async () => {
    const { id, tarea } = await conTarea();
    const nada = { titulo: "Escriba el título", fichero: "Elija un fichero" };
    await seRechaza(() => anadir(id, " ", ""), 400, mal(nada));
    await seRechaza(() => anadir(id, " ", new File([], "")), 400, mal(nada));
    await seRechaza(() => anadirATarea(id, tarea, " ", ""), 400, mal(nada));
    await seRechaza(() => llamar("POST", `/api/nc-proyecto/${id}/documentos`, {}), 400, mal(nada));
    await seRechaza(
      () => anadir(id, "x".repeat(256), pdf("a.exe")),
      400,
      mal({ titulo: "No puede pasar de 255 caracteres", fichero: EXTENSION }),
    );
    await seRechaza(() => anadir(id, "Uno", pdf("pdf")), 400, mal({ fichero: EXTENSION }));
    expect((await anadir(id, "x".repeat(255))).estado).toBe(201);
  });

  it("un título repetido entre los de la NC y los de sus tareas, sin distinguir mayúsculas, no; en otra NC, sí", async () => {
    const { id, accion, tarea } = await conTarea();
    const otra = await insertar("tbncaccionesrealizadas", "idaccionrealizada", {
      idaccioncorrectiva: accion,
      naccion: null,
    });
    expect((await anadir(id, "Título ñ")).estado).toBe(201);
    const enLaNc = mal({ titulo: repetido("en la no conformidad") });
    await seRechaza(() => anadir(id, " TÍTULO Ñ "), 400, enLaNc);
    await seRechaza(() => anadirATarea(id, tarea, "título ñ"), 400, enLaNc);
    expect((await anadirATarea(id, tarea, "De la tarea")).estado).toBe(201);
    const enLaTarea = mal({ titulo: repetido("en la tarea 1.1") });
    await seRechaza(() => anadirATarea(id, tarea, "DE LA TAREA"), 400, enLaTarea);
    await seRechaza(() => anadirATarea(id, otra, "DE LA TAREA"), 400, enLaTarea);
    await seRechaza(() => anadir(id, "DE LA TAREA"), 400, enLaTarea);
    expect((await anadirATarea(id, otra, "Sin número")).estado).toBe(201);
    await seRechaza(() => anadir(id, "sin número"), 400, mal({ titulo: repetido("en una tarea") }));
    const { id: ajena, tarea: suya } = await conTarea();
    expect((await anadir(ajena, "Título ñ")).estado).toBe(201);
    expect((await anadirATarea(ajena, suya, "De la tarea")).estado).toBe(201);
  });

  it("si el Access guarda a la vez ese título, el índice responde lo mismo y no queda fichero", async () => {
    const { id } = await nuevaNc();
    const antes = await enCarpeta();
    const respuesta = await mientras(
      async (trx) => {
        // Sin la clave ajena, que haría esperar antes: así solo lo para el índice.
        await sql`SET LOCAL session_replication_role = replica`.execute(trx);
        await sql`INSERT INTO noconformidades_legacy.tbncdocumentos (idnoconformidad, documento)
          VALUES (${id}, 'A la vez')`.execute(trx);
      },
      () => anadir(id, "A la vez"),
    );
    expect(respuesta).toEqual({
      estado: 400,
      cuerpo: mal({ titulo: repetido("en la no conformidad") }),
    });
    expect(await enCarpeta()).toEqual(antes);
    expect(await historial("idnc", id)).toEqual([]);
  });

  it("dos a la vez: con el mismo título, solo uno; con distinto, los dos con su fichero", async () => {
    const { id, tarea } = await conTarea();
    const iguales = await Promise.all([anadir(id, "Mismo"), anadir(id, "MISMO")]);
    expect(iguales.map((r) => r.estado).toSorted()).toEqual([201, 400]);
    const cruzados = await Promise.all([anadir(id, "Cruce"), anadirATarea(id, tarea, "CRUCE")]);
    expect(cruzados.map((r) => r.estado).toSorted()).toEqual([201, 400]);
    const [uno, dos] = await Promise.all([
      anadir(id, "Uno", pdf("a.pdf", Buffer.from("uno"))),
      anadir(id, "Dos", pdf("a.pdf", Buffer.from("dos"))),
    ]);
    expect([uno?.estado, dos?.estado]).toEqual([201, 201]);
    expect((await contenidoDe(uno?.cuerpo.archivo)).toString()).toBe("uno");
    expect((await contenidoDe(dos?.cuerpo.archivo)).toString()).toBe("dos");
  });

  describe("a la vez que otra persona borra su tarea", () => {
    const preparar = async () => {
      const { id, tarea } = await conTarea();
      const { cuerpo } = await llamar("GET", `/api/nc-proyecto/${id}/tareas/${tarea}/edicion`);
      const { valores, huella } = cuerpo;
      return {
        id,
        tarea,
        bloquear: (trx: Transaction<Database>) =>
          sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
            WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx),
        subir: () => anadirATarea(id, tarea, "A la vez"),
        borrar: () =>
          llamar("DELETE", `/api/nc-proyecto/${id}/tareas/${tarea}`, {
            base: { ...valores, huella },
          }),
      };
    };
    const existe = async (tarea: number) =>
      (await filas("tbncaccionesrealizadas")).some((t) => t.idaccionrealizada === tarea);

    it("si se sube antes, no se borra: quien borra no sabía que estaba", async () => {
      const { id, tarea, bloquear, subir, borrar } = await preparar();
      const [subida, borrado] = await enOrden(db, bloquear, [subir, borrar]);
      expect([subida?.estado, borrado?.estado]).toEqual([201, 409]);
      expect(borrado?.cuerpo).toMatchObject({ codigo: "cambiada", documentos: 1 });
      expect(await existe(tarea)).toBe(true);
      expect(await documento(subida?.cuerpo.id)).toMatchObject({
        idaccionrealizada: tarea,
        idnoconformidad: null,
        idnoconformidadresultante: id,
      });
      expect(await enCarpeta()).toContain(subida?.cuerpo.archivo);
    });

    it("si se borra antes, no se sube, y no queda ni la fila ni el fichero", async () => {
      const { tarea, bloquear, subir, borrar } = await preparar();
      const antes = [await filas("tbncdocumentos"), await enCarpeta()];
      const [borrado, subida] = await enOrden(db, bloquear, [borrar, subir]);
      expect([borrado?.estado, subida?.estado]).toEqual([200, 404]);
      expect(await existe(tarea)).toBe(false);
      expect([await filas("tbncdocumentos"), await enCarpeta()]).toEqual(antes);
    });
  });

  it("404 si no existe o la tarea es de otra NC; 409 si está borrada o vinculada, también en sus tareas", async () => {
    const { id } = await nuevaNc();
    const { tarea: ajena } = await conTarea();
    await seRechaza(() => anadir(999_999, "Uno"), 404, NO_EXISTE);
    await seRechaza(() => anadirATarea(id, ajena, "Uno"), 404, NO_EXISTE);
    await seRechaza(() => anadir("x", "Uno"), 400, { error: "Identificador no válido." });
    const original = await nuevaNc();
    for (const [cambios, error] of [
      [{ borrado: -1 }, "Está borrada. Para cambiarla, primero hay que habilitarla."],
      [
        { idncasociada: original.id },
        `Está vinculada a ${original.codigo}: los documentos son los de la original y se cambian allí.`,
      ],
    ] as const) {
      const nc = await conTarea(cambios);
      const suyo = await delAccess({ idnoconformidad: nc.id });
      const deTarea = await delAccess({ idaccionrealizada: nc.tarea });
      await seRechaza(() => anadir(nc.id, "Uno"), 409, { error });
      await seRechaza(() => anadirATarea(nc.id, nc.tarea, "Uno"), 409, { error });
      for (const documento of [suyo, deTarea]) {
        await seRechaza(() => renombrar(nc.id, documento, "Antiguo", "Otro"), 409, { error });
        await seRechaza(() => eliminar(nc.id, documento, "Antiguo"), 409, { error });
      }
    }
  });
});

describe("si algo falla al añadir, no queda ni fila ni fichero", () => {
  it("el histórico", async () => {
    const { id } = await nuevaNc();
    const antes = await todo();
    await conHistorialRoto("Alta de Documento de NC de Proyecto", async () => {
      expect((await anadir(id, "Uno")).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("quien firma, que no tiene usuario de red", async () => {
    const { id } = await nuevaNc();
    const antes = await todo();
    expect((await anadir(id, "Uno", pdf(), { sub: "999999" })).estado).toBe(409);
    expect(await todo()).toEqual(antes);
  });

  it("la confirmación, ya con el fichero escrito", async () => {
    const { id } = await nuevaNc();
    const antes = await todo();
    await conConfirmacionRota(async () => {
      expect((await anadir(id, "Uno")).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("la escritura del fichero: el código de la NC no puede llevar a otra carpeta", async () => {
    const { id } = await nuevaNc({ codigonoconformidad: "../NC/9999" });
    await seRechaza(() => anadir(id, "Título secreto"), 502, NO_GUARDADO);
    expect(lineas.join("")).toContain("Document file could not be written");
    expect(lineas.join("")).not.toMatch(/secreto|Informe|NC\/9999|nc-escritura/);
  });

  it("si ya hay un fichero con el nombre que le toca, falla y lo deja como estaba", async () => {
    const { id, codigo } = await nuevaNc();
    const nombre = `${codigo}_w${await proximo()}.pdf`;
    await writeFile(join(raiz, nombre), "de otro");
    await seRechaza(() => anadir(id, "Uno"), 502, NO_GUARDADO);
    expect((await contenidoDe(nombre)).toString()).toBe("de otro");
  });
});

describe("cambiar el título", () => {
  it("cambia solo el título, y el histórico lleva los dos", async () => {
    const { id, codigo } = await nuevaNc();
    const nombreanexo = `${codigo}_01.pdf`;
    const documentoId = await delAccess({ idnoconformidad: id, nombreanexo }, "suyo");
    const antes = await documento(documentoId);
    const carpeta = await enCarpeta();
    expect(await renombrar(id, documentoId, "Antiguo", " Nuevo ")).toEqual({
      estado: 200,
      cuerpo: { id: documentoId, titulo: "Nuevo", archivo: nombreanexo },
    });
    expect(await documento(documentoId)).toEqual({ ...antes, documento: "Nuevo" });
    expect(await enCarpeta()).toEqual(carpeta);
    expect((await contenidoDe(nombreanexo)).toString()).toBe("suyo");
    expect(await historial("idnc", id)).toMatchObject([
      {
        titulo: "Edición de Documento de NC de Proyecto",
        usuario: "prueba03",
        linea: "\r\nEdición de Documento\r\nDocumento_Inicial:Antiguo|Documento_Final:Nuevo",
      },
    ]);
  });

  it("se compara con los de la NC y los de sus tareas, sea de quien sea; el de una tarea queda en su histórico", async () => {
    const { id, tarea } = await conTarea();
    const deNc = await delAccess({ idnoconformidad: id, documento: "De la NC" });
    await delAccess({ idaccionrealizada: tarea, documento: "Otro" });
    const suyo = await delAccess({ idaccionrealizada: tarea });
    const enLaTarea = mal({ titulo: repetido("en la tarea 1.1") });
    await seRechaza(() => renombrar(id, suyo, "Antiguo", "OTRO"), 400, enLaTarea);
    await seRechaza(() => renombrar(id, deNc, "De la NC", "OTRO"), 400, enLaTarea);
    const enLaNc = mal({ titulo: repetido("en la no conformidad") });
    await seRechaza(() => renombrar(id, suyo, "Antiguo", "DE LA NC"), 400, enLaNc);
    expect((await renombrar(id, suyo, "Antiguo", "Libre")).estado).toBe(200);
    expect(await historial("idar", tarea)).toMatchObject([
      { titulo: "Edición de Documento de AR de Proyecto" },
    ]);
  });

  it("los que ya se repetían siguen, y se les puede poner uno libre", async () => {
    const { id, tarea } = await conTarea();
    const deNc = await delAccess({ idnoconformidad: id });
    const deTarea = await delAccess({ idaccionrealizada: tarea });
    const ficha: FichaNc = (await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo;
    expect(ficha.documentos.map((d) => d.titulo)).toEqual(["Antiguo", "Antiguo"]);
    expect((await renombrar(id, deTarea, "Antiguo", "Libre")).estado).toBe(200);
    expect(await documento(deNc)).toMatchObject({ documento: "Antiguo" });
  });

  it.each([
    ["vacío", " ", "Escriba el título"],
    ["demasiado largo", "x".repeat(256), "No puede pasar de 255 caracteres"],
    ["igual", "Antiguo", "Es el mismo título que ya tiene"],
    ["igual salvo las mayúsculas, como en el Access", "ANTIGUO", "Es el mismo título que ya tiene"],
    ["el de otro", "otro", repetido("en la no conformidad")],
  ])("%s, no", async (_caso, titulo, mensaje) => {
    const { id } = await nuevaNc();
    await delAccess({ idnoconformidad: id, documento: "Otro" });
    const suyo = await delAccess({ idnoconformidad: id });
    await seRechaza(() => renombrar(id, suyo, "Antiguo", titulo), 400, mal({ titulo: mensaje }));
  });

  it("si ya no es el que se miraba, 409 con el de ahora; al eliminar, también", async () => {
    const { id } = await nuevaNc();
    const suyo = await delAccess({ idnoconformidad: id });
    await renombrar(id, suyo, "Antiguo", "Cambiado", { sub: "4" });
    const cambiada = {
      error: "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: FECHA_Y_HORA,
      titulo: "Cambiado",
    };
    await seRechaza(() => renombrar(id, suyo, "Antiguo", "Otro"), 409, cambiada);
    await seRechaza(() => eliminar(id, suyo, "Antiguo"), 409, cambiada);
  });

  it("404 si no existe o es de otra NC, y 400 sin la base", async () => {
    const { id } = await nuevaNc();
    const ajeno = await delAccess({ idaccionrealizada: (await conTarea()).tarea });
    const sinBase = { error: "La petición no es válida.", campos: {} };
    for (const otro of [ajeno, 999_999]) {
      await seRechaza(() => renombrar(id, otro, "Antiguo", "Otro"), 404, NO_EXISTE);
      await seRechaza(() => eliminar(id, otro, "Antiguo"), 404, NO_EXISTE);
    }
    const url = `/api/nc-proyecto/${id}/documentos/${ajeno}`;
    await seRechaza(() => llamar("PUT", url, { titulo: "Otro" }), 400, sinBase);
    await seRechaza(() => llamar("DELETE", url), 400, sinBase);
  });
});

describe("eliminar un documento", () => {
  const ELIMINADO = { estado: 200, cuerpo: { ficheroEliminado: true, aviso: null } };
  const COMPARTIDO = {
    estado: 200,
    cuerpo: {
      ficheroEliminado: false,
      aviso: "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.",
    },
  };
  const NO_BORRADO = {
    estado: 200,
    cuerpo: {
      ficheroEliminado: false,
      aviso:
        "El documento se ha eliminado, pero su fichero no se ha podido borrar de la carpeta de anexos.",
    },
  };

  it("quita la fila y su fichero, y ninguno más, y lo anota con su título y su NC", async () => {
    const { id, codigo } = await nuevaNc();
    const nombreanexo = `${codigo}_01.pdf`;
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo }, "suyo");
    await delAccess(
      { idnoconformidad: id, documento: "Otro", nombreanexo: `${codigo}_02.pdf` },
      "o",
    );
    const antes = await todo();
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(ELIMINADO);
    const despues = await todo();
    expect(despues.carpeta).toEqual(antes.carpeta.filter((f) => f !== nombreanexo));
    expect(despues.tablas.tbncdocumentos).toEqual(
      antes.tablas.tbncdocumentos.filter((d: Fila) => d.iddocumento !== suyo),
    );
    expect(await historial("idnc", id)).toMatchObject([
      { titulo: `Eliminación de Documento; Antiguo de NC:${codigo}`, linea: null, idar: null },
    ]);
    expect(lineas.join("")).not.toMatch(/Antiguo|_01\.pdf/);
  });

  it("el de una tarea sin terminar, aunque sea el único, y lo anota en ella", async () => {
    const { id, tarea } = await conTarea();
    const suyo = await delAccess({ idaccionrealizada: tarea });
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(ELIMINADO);
    expect(await historial("idar", tarea)).toMatchObject([
      { titulo: "Eliminación de Documento; Antiguo AR:Tarea", idnc: null },
    ]);
  });

  it("la única evidencia de una tarea terminada, no; con otra, sí", async () => {
    const { id, tarea } = await conTarea({}, TERMINADA);
    const una = await delAccess({ idaccionrealizada: tarea, nombreanexo: "unica.pdf" }, "única");
    const error =
      "Es la única evidencia de una tarea terminada. Añada otra antes de eliminar esta.";
    await seRechaza(() => eliminar(id, una, "Antiguo"), 409, { error });
    await delAccess({ idaccionrealizada: tarea, documento: "Otra" });
    expect(await eliminar(id, una, "Antiguo")).toEqual(ELIMINADO);
  });

  it("si dos personas eliminan a la vez las dos últimas, queda una", async () => {
    const { id, tarea } = await conTarea({}, TERMINADA);
    const una = await delAccess({ idaccionrealizada: tarea, nombreanexo: "u1.pdf" }, "una");
    const otra = await delAccess(
      { idaccionrealizada: tarea, documento: "Otra", nombreanexo: "u2.pdf" },
      "otra",
    );
    const respuestas = await Promise.all([
      eliminar(id, una, "Antiguo"),
      eliminar(id, otra, "Otra", { sub: "4" }),
    ]);
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([200, 409]);
    const quedan = (await filas("tbncdocumentos")).filter((d) => d.idaccionrealizada === tarea);
    expect(quedan).toHaveLength(1);
    expect((await enCarpeta()).filter((f) => /^u[12]\.pdf$/.test(f))).toEqual([
      quedan[0]?.nombreanexo,
    ]);
  });

  it("el que nombra una tarea que ya no existe es de la NC, también si era el único", async () => {
    const { id, codigo } = await nuevaNc();
    const suelto = await delAccess({ idnoconformidad: id, idaccionrealizada: 888_888 });
    await seRechaza(
      () => anadir(id, "ANTIGUO"),
      400,
      mal({ titulo: repetido("en la no conformidad") }),
    );
    expect((await renombrar(id, suelto, "Antiguo", "Nuevo")).estado).toBe(200);
    expect(await eliminar(id, suelto, "Nuevo")).toEqual(ELIMINADO);
    expect((await historial("idnc", id)).map((l) => l.titulo)).toEqual([
      "Edición de Documento de NC de Proyecto",
      `Eliminación de Documento; Nuevo de NC:${codigo}`,
    ]);
  });

  it.each([
    ["con otras mayúsculas", "COMPARTIDO.PDF"],
    ["con un espacio al final, que Windows quita", "compartido.pdf "],
    ["con una ruta", ".\\compartido.pdf"],
  ])(
    "si otro documento de proyecto usa su fichero, %s, el fichero se queda",
    async (_caso, nombre) => {
      const { id } = await nuevaNc();
      const suyo = await delAccess(
        { idnoconformidad: id, nombreanexo: "compartido.pdf" },
        "de dos",
      );
      const otro = await delAccess({ idnoconformidad: (await nuevaNc()).id, nombreanexo: nombre });
      expect(await eliminar(id, suyo, "Antiguo")).toEqual(COMPARTIDO);
      expect(await documento(suyo)).toBeUndefined();
      expect(await documento(otro)).toBeDefined();
      expect((await contenidoDe("compartido.pdf")).toString()).toBe("de dos");
      await sql`DELETE FROM noconformidades_legacy.tbncdocumentos
      WHERE iddocumento = ${otro}`.execute(db);
    },
  );

  it.each([
    ["la eñe, en mayúscula", "a\u00f1o.pdf", "A\u00d1O.PDF"],
    ["la tilde, guardada en dos partes", "acci\u00f3n.pdf", "accio\u0301n.pdf"],
    ["las dos cosas", "\u00e1mbito.pdf", "A\u0301MBITO.pdf"],
  ])("también es el mismo si solo cambia %s", async (_caso, suNombre, nombre) => {
    const { id } = await nuevaNc();
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo: suNombre }, "de dos");
    await delAccess({ idnoconformidad: (await nuevaNc()).id, nombreanexo: nombre });
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(COMPARTIDO);
    expect((await contenidoDe(suNombre)).toString()).toBe("de dos");
  });

  describe("lo que pasa entre confirmar y borrar el fichero", () => {
    /** Ejecuta `orden` al confirmar la eliminación, cuando ya se había mirado si alguien más lo usaba. */
    const alConfirmar = async (orden: string, hacer: () => Promise<unknown>) => {
      await sql
        .raw(`CREATE FUNCTION public.entremedias() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN ${orden}; RETURN NULL; END $$`)
        .execute(db);
      await sql`CREATE CONSTRAINT TRIGGER entremedias AFTER DELETE
        ON noconformidades_legacy.tbncdocumentos DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION public.entremedias()`.execute(db);
      try {
        await hacer();
      } finally {
        await sql`DROP FUNCTION public.entremedias() CASCADE`.execute(db);
      }
    };

    it("si el Access guarda otro con ese nombre, el fichero se queda", async () => {
      const { id } = await nuevaNc();
      const otra = await nuevaNc();
      const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "tarde.pdf" }, "en uso");
      await alConfirmar(
        `INSERT INTO noconformidades_legacy.tbncdocumentos (idnoconformidad, documento, nombreanexo)
          VALUES (${otra.id}, 'Del Access', 'TARDE.pdf')`,
        async () => expect(await eliminar(id, suyo, "Antiguo")).toEqual(COMPARTIDO),
      );
      expect(await documento(suyo)).toBeUndefined();
      expect((await contenidoDe("tarde.pdf")).toString()).toBe("en uso");
    });

    it("si no se puede volver a mirar, el fichero se queda, y se dice", async () => {
      const { id } = await nuevaNc();
      const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "duda.pdf" }, "en duda");
      try {
        await alConfirmar(
          "ALTER TABLE noconformidades_legacy.tbdocumentosauditorias RENAME COLUMN nombreanexo TO otro",
          async () => {
            const { estado, cuerpo } = await eliminar(id, suyo, "Antiguo");
            expect([estado, cuerpo.ficheroEliminado]).toEqual([200, false]);
            expect(cuerpo.aviso).toContain("no se ha podido borrar");
          },
        );
      } finally {
        await sql`ALTER TABLE noconformidades_legacy.tbdocumentosauditorias
          RENAME COLUMN otro TO nombreanexo`.execute(db);
      }
      expect(await documento(suyo)).toBeUndefined();
      expect((await contenidoDe("duda.pdf")).toString()).toBe("en duda");
    });
  });

  it("si lo usa uno de auditoría, también se queda", async () => {
    const { id } = await nuevaNc();
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "auditado.pdf" }, "de dos");
    await insertar("tbdocumentosauditorias", "iddocumento", {
      idauditoria: 1,
      documento: "De auditoría",
      nombreanexo: "..\\..\\Anexos\\Auditado.pdf",
    });
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(COMPARTIDO);
    expect((await contenidoDe("auditado.pdf")).toString()).toBe("de dos");
  });

  it.each([
    ["falta en la carpeta", "no-esta.pdf"],
    ["no tiene nombre", null],
  ])("si su fichero %s, no es un error", async (_caso, nombreanexo) => {
    const { id } = await nuevaNc();
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo });
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(ELIMINADO);
    expect(await documento(suyo)).toBeUndefined();
  });

  it("si no se puede borrar, el documento no vuelve, se dice y se registra sin nombres", async () => {
    const { id } = await nuevaNc();
    // Una carpeta con ese nombre no se puede borrar como un fichero, sea quien sea quien ejecuta la prueba.
    await mkdir(join(raiz, "carpeta.pdf"));
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "carpeta.pdf" });
    expect(await eliminar(id, suyo, "Antiguo")).toEqual(NO_BORRADO);
    expect(await documento(suyo)).toBeUndefined();
    expect(await historial("idnc", id)).toHaveLength(1);
    const error = lineas.find((l) => l.includes("Deleted document file could not be removed"));
    expect(error).toContain('"ERROR"');
    expect(lineas.join("")).not.toMatch(/Antiguo|carpeta\.pdf|nc-escritura/);
  });

  it("con un nombre que saldría de la carpeta, o que es un enlace, solo se quita la fila", async () => {
    const { id } = await nuevaNc();
    const fuera = await mkdtemp(join(tmpdir(), "nc-fuera-"));
    const victima = join(fuera, "victima.pdf");
    await writeFile(victima, "intacto");
    await symlink(fuera, join(raiz, "enlace.pdf"), "junction");
    await mkdir(join(raiz, "dentro"));
    await writeFile(join(raiz, "dentro", "a.pdf"), "intacto");
    const antes = await enCarpeta();
    const relativa = `../${fuera.split(/[\\/]/).at(-1)}/victima.pdf`;
    for (const nombreanexo of [
      relativa,
      relativa.replaceAll("/", "\\"),
      victima,
      "dentro/a.pdf",
      "dentro\\a.pdf",
      "..",
      "enlace.pdf",
    ]) {
      const suyo = await delAccess({ idnoconformidad: id, nombreanexo });
      expect(await eliminar(id, suyo, "Antiguo"), nombreanexo).toEqual(NO_BORRADO);
      expect(await documento(suyo)).toBeUndefined();
    }
    expect(await enCarpeta()).toEqual(antes);
    expect((await readFile(victima)).toString()).toBe("intacto");
    expect((await contenidoDe(join("dentro", "a.pdf"))).toString()).toBe("intacto");
    await rm(fuera, { recursive: true });
  });

  it("si falla el histórico, siguen el documento y su fichero", async () => {
    const { id, codigo } = await nuevaNc();
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "sigue.pdf" }, "sigue");
    const antes = await todo();
    await conHistorialRoto(`Eliminación de Documento; Antiguo de NC:${codigo}`, async () => {
      expect((await eliminar(id, suyo, "Antiguo")).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });
});

describe("una tarea con su evidencia, a la vez", () => {
  const BASE = {
    tarea: "Tarea",
    inicio: "2026-02-03",
    finPrevisto: "2099-02-10",
    finReal: "",
    responsable: "prueba01",
    notas: "Nota",
  };
  const NUEVA = { ...BASE, tarea: "Tarea nueva", finReal: "2026-02-12" };
  const terminar = (nc: Id, tarea: Id, campos: Record<string, string | File>, valores = {}) => {
    const datos = {
      base: BASE,
      valores: { ...BASE, finReal: "2026-02-12", ...valores },
      motivo: "M",
    };
    const url = `/api/nc-proyecto/${nc}/tareas/${tarea}`;
    return mandar("PUT", url, { datos: JSON.stringify(datos), ...campos });
  };
  const crear = (
    nc: Id,
    accion: Id,
    campos: Record<string, string | File>,
    datos: object = NUEVA,
  ) =>
    mandar("POST", `/api/nc-proyecto/${nc}/acciones/${accion}/tareas`, {
      datos: JSON.stringify(datos),
      ...campos,
    });
  const deLaTarea = async (tarea: number) =>
    (await filas("tbncdocumentos")).filter((d) => d.idaccionrealizada === tarea);

  it("terminarla y replanificarla guarda el documento, el fichero, la tarea y el histórico, y cierra la NC", async () => {
    const { id, codigo, tarea } = await conTarea();
    const campos = { evidencia: pdf("Acta final.docx"), tituloEvidencia: " Acta " };
    expect(await terminar(id, tarea, campos, { finPrevisto: "2099-03-01" })).toEqual({
      estado: 200,
      cuerpo: { codigo, estadoAntes: "ENEJECUCION", estado: "Cerrada" },
    });
    const [suyo] = await deLaTarea(tarea);
    const nombreanexo = `${codigo}_AR${String(tarea).padStart(4, "0")}_w${suyo?.iddocumento}.docx`;
    expect(suyo).toMatchObject({
      documento: "Acta",
      nombreanexo,
      idnoconformidad: null,
      idnoconformidadresultante: id,
    });
    expect((await contenidoDe(nombreanexo)).equals(BYTES)).toBe(true);
    expect((await historial("idar", tarea)).map((l) => l.titulo)).toEqual([
      "Alta de Documento de AR de Proyecto",
      "Edición de Acción Realizada",
      "Alta de Replanificación",
    ]);
  });

  it("crearla ya terminada; sin título, el nombre del fichero", async () => {
    const { id, accion } = await conTarea({}, TERMINADA);
    const { estado, cuerpo } = await crear(id, accion, { evidencia: pdf("Acta v1.2.pdf") });
    expect({ estado, cuerpo }).toMatchObject({ estado: 201, cuerpo: { estado: "Cerrada" } });
    const tarea = (await filas("tbncaccionesrealizadas")).find(
      (t) => t.idaccionrealizada === cuerpo.id,
    );
    expect(tarea).toMatchObject({ fechafinreal: "2026-02-12T00:00:00", estado: "FINALIZADA" });
    const [suyo] = await deLaTarea(cuerpo.id);
    expect(suyo).toMatchObject({ documento: "Acta v1.2" });
    expect((await contenidoDe(suyo?.nombreanexo)).equals(BYTES)).toBe(true);
    expect((await historial("idar", cuerpo.id)).map((l) => l.titulo)).toEqual([
      "Alta de Acción Realizada",
      "Alta de Documento de AR de Proyecto",
    ]);
  });

  it("sin el fichero, o con uno que no vale, se dice con lo demás", async () => {
    const { id, accion, tarea } = await conTarea();
    const falta = { evidencia: "Adjunte la evidencia" };
    await seRechaza(() => crear(id, accion, {}), 400, mal(falta));
    await seRechaza(() => terminar(id, tarea, { evidencia: new File([], "") }), 400, mal(falta));
    await seRechaza(
      () => terminar(id, tarea, { evidencia: pdf("a.exe") }, { tarea: "" }),
      400,
      mal({ tarea: "Escriba la tarea", evidencia: EXTENSION }),
    );
    await delAccess({ idaccionrealizada: tarea, documento: "Acta" });
    const enLaTarea = { tituloEvidencia: repetido("en la tarea 1.1") };
    await seRechaza(() => terminar(id, tarea, { evidencia: pdf("ACTA.pdf") }), 400, mal(enLaTarea));
    const url = `/api/nc-proyecto/${id}/tareas/${tarea}`;
    const sinDatos = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => mandar("PUT", url, { datos: "{", evidencia: pdf() }), 400, sinDatos);
  });

  it("un título escrito no se repite con los de la NC ni con los de otra tarea; el del fichero no lo impide", async () => {
    const { id, accion, tarea } = await conTarea({}, TERMINADA);
    await delAccess({ idnoconformidad: id, documento: "Acta" });
    await delAccess({ idaccionrealizada: tarea, documento: "Foto" });
    const escrito = (tituloEvidencia: string) => () =>
      crear(id, accion, { evidencia: pdf("Fichero.pdf"), tituloEvidencia });
    const enLaNc = { tituloEvidencia: repetido("en la no conformidad") };
    await seRechaza(escrito("ACTA"), 400, mal(enLaNc));
    const enLaTarea = { tituloEvidencia: repetido("en la tarea 1.1") };
    await seRechaza(escrito("foto"), 400, mal(enLaTarea));
    // La web manda como título el nombre del fichero si nadie lo cambia.
    for (const tituloEvidencia of ["", "Acta"]) {
      const datos = { ...NUEVA, tarea: `Con «${tituloEvidencia}»` };
      const { estado, cuerpo } = await crear(
        id,
        accion,
        { evidencia: pdf("Acta.pdf"), tituloEvidencia },
        datos,
      );
      expect(estado).toBe(201);
      expect(await deLaTarea(cuerpo.id)).toMatchObject([{ documento: "Acta" }]);
    }
  });

  it("si falla la última fila del histórico, no queda nada de ninguna de las dos", async () => {
    const { id, accion, tarea } = await conTarea();
    const antes = await todo();
    await conHistorialRoto("Alta de Replanificación", async () => {
      const respuesta = await terminar(
        id,
        tarea,
        { evidencia: pdf() },
        { finPrevisto: "2099-03-01" },
      );
      expect(respuesta.estado).toBe(500);
    });
    await conHistorialRoto("Alta de Documento de AR de Proyecto", async () => {
      expect((await crear(id, accion, { evidencia: pdf() })).estado).toBe(500);
    });
    await conConfirmacionRota(async () => {
      expect((await terminar(id, tarea, { evidencia: pdf() })).estado).toBe(500);
      expect((await crear(id, accion, { evidencia: pdf() })).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("si no se puede escribir el fichero, tampoco se guarda la tarea", async () => {
    const { id, accion, tarea } = await conTarea({ codigonoconformidad: "NC/9998" });
    await seRechaza(() => terminar(id, tarea, { evidencia: pdf() }), 502, NO_GUARDADO);
    await seRechaza(() => crear(id, accion, { evidencia: pdf() }), 502, NO_GUARDADO);
  });
});
