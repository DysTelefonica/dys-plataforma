import { finished, Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
  tramosDeClave,
} from "@dys/almacen-ficheros";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import {
  EXTENSIONES_DOCUMENTO,
  MENSAJES_DOCUMENTO,
  type RechazoDocumento,
} from "../shared/documentos-proyecto.js";
import type { FichaNc } from "../shared/ficha-proyecto.js";
import type { Database } from "./db.js";
import { SIN_ALMACEN } from "./documentos.js";
import { PETICION_NO_VALIDA, type Respuesta, rechazo } from "./edicion-proyecto.js";
import type { EntradaHistorial } from "./historial.js";

/*
 * El fichero de un documento de proyecto: cómo llega, cómo se comprueba y cómo se guarda con su fila. Lo comparten los
 * documentos (documentos-proyecto.ts) y la evidencia de una tarea (tareas-proyecto.ts). «DP» es DocumentoProyecto.cls y
 * «DO», DocumentoProyectoOperaciones.cls, del código del Access.
 */

const NO_GUARDADO = "No se ha podido guardar el fichero. No se ha cambiado nada.";
/** Lo que puede ocupar lo demás del formulario: lo mismo que Fastify admite en un JSON. */
const RESTO_DEL_FORMULARIO = 1024 * 1024;

/** La carpeta «Anexos» del Access, donde están todos juntos (DP:66). */
export type Carpeta = { raiz: string; almacen: PuertoAlmacenAnexos; maxBytes: number };
export const abrirCarpeta = (raiz: string | undefined, maxBytes: number): Carpeta | undefined =>
  raiz === undefined ? undefined : { raiz, almacen: adaptadorAnexosFs(raiz), maxBytes };

/** Cada subida ocupa en memoria varias veces lo que su fichero: medido, más de tres de 50 MB pueden tumbar el servidor. */
const MAX_SUBIDAS = 3;
const DEMASIADAS =
  "Se están subiendo otros ficheros en este momento. No se ha guardado nada: espere un momento y vuelva a grabar.";
let subidas = 0;

/**
 * Las rutas de `rutas` admiten además `multipart/form-data`: su cuerpo es un `FormData`. Lo lee Node, sin dependencias,
 * y entero en memoria: así no se bloquea la NC mientras llega. El límite lo pone `ANEXOS_MAX_MB`.
 * Se llama después de comprobar el permiso: quien no puede escribir no ocupa sitio.
 */
export function aceptarFormularios(rutas: FastifyInstance, carpeta: Carpeta | undefined): void {
  rutas.addHook("onRequest", async ({ headers }, reply) => {
    if (!headers["content-type"]?.startsWith("multipart/form-data")) return;
    if (subidas >= MAX_SUBIDAS) return reply.code(503).send({ error: DEMASIADAS });
    subidas++;
    // Acabe como acabe, también si se corta a medias.
    finished(reply.raw, () => {
      subidas--;
    });
  });
  rutas.addContentTypeParser(
    "multipart/form-data",
    { parseAs: "buffer", bodyLimit: (carpeta?.maxBytes ?? 0) + RESTO_DEL_FORMULARIO },
    async ({ headers }: { headers: { "content-type"?: string } }, cuerpo: Buffer<ArrayBuffer>) => {
      const tipo = { "content-type": headers["content-type"] ?? "" };
      try {
        return await new Response(cuerpo, { headers: tipo }).formData();
      } catch {
        throw Object.assign(new Error(PETICION_NO_VALIDA), { statusCode: 400 });
      }
    },
  );
}

/** El texto y el fichero de un formulario. Un navegador manda sin nombre el fichero que no se ha elegido. */
export function textoDe(formulario: FormData, campo: string): string {
  const valor = formulario.get(campo);
  return typeof valor === "string" ? valor : "";
}
export function ficheroDe(formulario: FormData, campo: string): File | undefined {
  const valor = formulario.get(campo);
  return valor instanceof File && valor.name !== "" ? valor : undefined;
}

/** El nombre sin extensión y la extensión, como `GetBaseName` y `GetExtensionName`. */
export function partesDe(nombre: string): { base: string; extension: string } {
  const punto = nombre.lastIndexOf(".");
  return punto < 0
    ? { base: nombre, extension: "" }
    : { base: nombre.slice(0, punto), extension: nombre.slice(punto + 1) };
}

/** De quién es un documento: de la NC (`idnc`) o de una tarea (`idar`), como en su histórico. */
export type Dueno = { de: Extract<EntradaHistorial["de"], "idnc" | "idar">; id: number };

/** Lo que no vale del título y del fichero, si llega. `propio` es el documento que se cambia. */
export async function comprobarDocumento(
  trx: Transaction<Database>,
  { de, id }: Dueno,
  titulo: string,
  fichero?: File,
  propio = 0,
): Promise<RechazoDocumento["campos"]> {
  const campos: RechazoDocumento["campos"] = {};
  if (titulo === "") campos.titulo = MENSAJES_DOCUMENTO.sinTitulo;
  else if (titulo.length > 255) campos.titulo = MENSAJES_DOCUMENTO.largo;
  else {
    // DO:97-105: entre los de la NC o entre los de la tarea, sin distinguir mayúsculas.
    const columna = de === "idnc" ? "idnoconformidad" : "idaccionrealizada";
    const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbncdocumentos
      WHERE ${sql.ref(columna)} = ${id} AND iddocumento <> ${propio}
        AND lower(documento) = lower(${titulo})`.execute(trx);
    if (rows.length > 0) campos.titulo = MENSAJES_DOCUMENTO.repetido;
  }
  if (fichero && !EXTENSIONES_DOCUMENTO.includes(partesDe(fichero.name).extension.toLowerCase())) {
    campos.fichero = MENSAJES_DOCUMENTO.extension;
  }
  return campos;
}

/** Solo un nombre de la propia carpeta: con otra cosa, falla. Los enlaces los rechaza el almacén. */
function exigirNombre(nombre: string): void {
  if (tramosDeClave(nombre).length > 1) {
    throw new ErrorAlmacenAnexos("clave-invalida", "El nombre del anexo lleva una carpeta.");
  }
}
export async function borrarFichero({ almacen }: Carpeta, nombre: string): Promise<void> {
  exigirNombre(nombre);
  await almacen.borrar(nombre);
}

export type Documento = FichaNc["documentos"][number];
/** Reserva la fila y escribe el fichero, ya comprobados. Devuelve el documento y lo que hay que anotar. */
export type GuardarDocumento = (
  trx: Transaction<Database>,
  nc: number,
  dueno: Dueno,
  titulo: string,
  fichero: File,
) => Promise<{ documento: Documento; entrada: Omit<EntradaHistorial, "persona"> }>;

/** Borra el fichero que se acaba de escribir, salvo que su fila haya quedado confirmada aunque se avisara de un fallo. */
async function deshacer(
  carpeta: Carpeta,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  { id, nombre }: { id: number; nombre: string },
): Promise<void> {
  try {
    const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbncdocumentos
      WHERE iddocumento = ${id}`.execute(db);
    if (rows.length === 0) await borrarFichero(carpeta, nombre);
  } catch (error) {
    log.error({ err: error, documento: id }, "Orphan document file could not be removed");
  }
}

/**
 * Una escritura que guarda un fichero dentro de su transacción (D-39): la fila, el fichero, el histórico y la
 * confirmación, en ese orden. Si algo falla después de escribirlo, también al confirmar, se borra ese fichero y ninguno
 * más. Si el proceso muere en medio queda un fichero sin fila: no estorba, porque su nombre no se repite.
 */
export async function conFichero(
  carpeta: Carpeta | undefined,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  fichero: File | undefined,
  escritura: (guardar: GuardarDocumento) => Promise<Respuesta>,
): Promise<Respuesta> {
  if (!carpeta) return rechazo(503, SIN_ALMACEN);
  if (fichero && fichero.size > carpeta.maxBytes) {
    return rechazo(413, MENSAJES_DOCUMENTO.demasiadoGrande(carpeta.maxBytes));
  }
  let escrito: { id: number; nombre: string } | undefined;

  const guardar: GuardarDocumento = async (trx, nc, dueno, titulo, elegido) => {
    const tarea = dueno.de === "idar" ? dueno.id : null;
    // DO:226-238: el de una tarea no lleva `idnoconformidad`.
    const { rows } = await sql<{ id: number; codigo: string }>`
      INSERT INTO noconformidades_legacy.tbncdocumentos
        (idnoconformidad, idaccionrealizada, idnoconformidadresultante, documento)
      VALUES (${tarea === null ? nc : null}, ${tarea}, ${nc}, ${titulo})
      RETURNING iddocumento AS id, (SELECT n.codigonoconformidad
        FROM noconformidades_legacy.tbnoconformidades n WHERE n.idnoconformidad = ${nc}) AS codigo`.execute(
      trx,
    );
    if (!rows[0]) throw new Error("No se ha creado el documento");
    const { id, codigo } = rows[0];
    // DP:219 y 266, con el identificador en vez del ordinal: no se repite. La «w» hace que el Access no lo tome por uno.
    const deTarea = tarea === null ? "" : `_AR${String(tarea).padStart(4, "0")}`;
    const nombre = `${codigo}${deTarea}_w${id}.${partesDe(elegido.name).extension}`;
    await sql`UPDATE noconformidades_legacy.tbncdocumentos SET nombreanexo = ${nombre}
      WHERE iddocumento = ${id}`.execute(trx);
    exigirNombre(nombre);
    // Si ya hay uno con ese nombre, falla sin tocarlo.
    const contenido = Readable.fromWeb(elegido.stream() as ReadableStream);
    await carpeta.almacen.guardar(nombre, contenido);
    escrito = { id, nombre };
    // DO:244-246: solo el título, pero aquí sí consta de qué NC o tarea es (D-41).
    const que = tarea === null ? "NC" : "AR";
    const entrada = { ...dueno, titulo: `Alta de Documento de ${que} de Proyecto`, linea: null };
    return { documento: { id, titulo, archivo: nombre }, entrada };
  };

  try {
    return await escritura(guardar);
  } catch (error) {
    if (escrito) await deshacer(carpeta, db, log, escrito);
    if (!(error instanceof ErrorAlmacenAnexos)) throw error;
    log.error({ err: error, causa: error.causa }, "Document file could not be written");
    return error.causa === "raiz-inexistente"
      ? rechazo(503, SIN_ALMACEN)
      : rechazo(502, NO_GUARDADO);
  }
}
