import { stat } from "node:fs/promises";
import { finished, Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
  tramosDeClave,
} from "@dys/almacen-ficheros";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import {
  EXTENSIONES_DOCUMENTO,
  MENSAJES_DOCUMENTO,
  type RechazoDocumento,
} from "../shared/documentos-proyecto.js";
import type { FichaNc } from "../shared/ficha-proyecto.js";
import type { Database } from "./db.js";
import { SIN_ALMACEN } from "./documentos.js";
import { PETICION_NO_VALIDA, type Respuesta, rechazo } from "./edicion-proyecto.js";
import { type Origen, tabla } from "./ficha-comun.js";
import type { EntradaHistorial } from "./historial.js";

/*
 * El fichero de un documento: cómo llega, cómo se comprueba y cómo se guarda con su fila. Lo comparten los documentos de
 * una NC (documentos-proyecto.ts), la evidencia de una tarea (tareas-proyecto.ts) y, salvo la fila, los de una auditoría
 * (edicion-auditoria.ts). Lo que cambia si la NC es de auditoría está en fichero-auditoria.ts. «DP» es
 * DocumentoProyecto.cls y «DO», DocumentoProyectoOperaciones.cls, del código del Access.
 */

const NO_GUARDADO = "No se ha podido guardar el fichero. No se ha cambiado nada.";
/** Lo que puede ocupar lo demás del formulario: lo mismo que Fastify admite en un JSON. */
const RESTO_DEL_FORMULARIO = 1024 * 1024;

/** La carpeta «Anexos» del Access, donde están todos juntos (DP:66), o la «Anexos Auditorias», con una por auditoría. */
export type Carpeta = { raiz: string; almacen: PuertoAlmacenAnexos; maxBytes: number };
export const abrirCarpeta = (raiz: string | undefined, maxBytes: number): Carpeta | undefined =>
  raiz === undefined ? undefined : { raiz, almacen: adaptadorAnexosFs(raiz), maxBytes };
export const estaMontada = async (carpeta: Carpeta | undefined): Promise<boolean> =>
  carpeta !== undefined &&
  (await stat(carpeta.raiz).catch(() => undefined))?.isDirectory() === true;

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

/** La columna que dice de quién es un documento. */
export const COLUMNA = {
  idnc: "idnoconformidad",
  idar: "idaccionrealizada",
} as const;
type TablaDocumentos = "tbncdocumentos" | "tbdocumentosauditorias";

/** Unos documentos con los que no se puede repetir un título, y dónde está cada uno. */
type Titulos = RawBuilder<unknown>;

export const EN_LA_NC = "en la no conformidad";
/**
 * Los de una NC y los de sus tareas, sea de quien sea el nuevo (constructor.bas:738-772). El Access solo los mira todos al
 * cambiar un título en la NC (Form_FormNCProyectoDocumentos.cls:383-399). Con `tarea`, solo los de esa.
 */
export const titulosDeNc = (
  { documentos, tareas, acciones, clave }: Origen,
  nc: number,
  tarea?: number,
): Titulos => sql`SELECT d.iddocumento, d.documento,
    CASE WHEN d.idnoconformidad IS NOT NULL THEN ${EN_LA_NC}::text
      ELSE coalesce('en la tarea ' || a.naccion || '.' || t.naccion, 'en una tarea') END AS donde
  FROM ${tabla(documentos)} d
  LEFT JOIN ${tabla(tareas)} t ON t.idaccionrealizada = d.idaccionrealizada
  LEFT JOIN ${tabla(acciones)} a ON a.idaccioncorrectiva = t.idaccioncorrectiva
  WHERE ${
    tarea === undefined
      ? sql`(d.idnoconformidad = ${nc} OR ${sql.ref(`a.${clave}`)} = ${nc})`
      : sql`d.idaccionrealizada = ${tarea}`
  }`;
/** Los propios de una auditoría, sin los de sus NC (DocumentoAuditoriaOperaciones.cls:264-267). */
export const titulosDeAuditoria = (id: number | RawBuilder<number>): Titulos =>
  sql`SELECT iddocumento, documento, 'en la auditoría' AS donde
    FROM noconformidades_legacy.tbdocumentosauditorias WHERE idauditoria = ${id}`;

/** Lo que no vale del título y del fichero, si llega. `propio` es el documento que se cambia. */
export async function comprobarDocumento(
  trx: Transaction<Database>,
  otros: Titulos,
  titulo: string,
  fichero?: File,
  propio = 0,
): Promise<RechazoDocumento["campos"]> {
  const campos: RechazoDocumento["campos"] = {};
  if (titulo === "") campos.titulo = MENSAJES_DOCUMENTO.sinTitulo;
  else if (titulo.length > 255) campos.titulo = MENSAJES_DOCUMENTO.largo;
  else {
    // Sin distinguir mayúsculas, como el Access.
    const { rows } = await sql<{ donde: string }>`SELECT o.donde FROM (${otros}) o
      WHERE o.iddocumento <> ${propio} AND lower(o.documento) = lower(${titulo})
      ORDER BY o.iddocumento LIMIT 1`.execute(trx);
    if (rows[0]) campos.titulo = MENSAJES_DOCUMENTO.repetido(rows[0].donde);
  }
  if (fichero && !EXTENSIONES_DOCUMENTO.includes(partesDe(fichero.name).extension.toLowerCase())) {
    campos.fichero = MENSAJES_DOCUMENTO.extension;
  }
  return campos;
}

/** Un nombre o, si hay unas dentro de otras, uno por cada una. */
type Subcarpeta = string | string[];

/**
 * Solo un nombre de la propia carpeta o de su `subcarpeta`, que son otros nombres: con otra cosa, también si alguno está
 * vacío, falla. Los enlaces los rechaza el almacén.
 */
export function claveDe(nombre: string, subcarpeta: Subcarpeta = []): string {
  const tramos = [subcarpeta, nombre].flat();
  if (tramos.some((tramo) => tramosDeClave(tramo).length > 1)) {
    throw new ErrorAlmacenAnexos("clave-invalida", "El nombre del anexo lleva una carpeta.");
  }
  return tramos.join("/");
}
export const borrarFichero = async (
  { almacen }: Carpeta,
  nombre: string,
  subcarpeta?: Subcarpeta,
): Promise<void> => almacen.borrar(claveDe(nombre, subcarpeta));

export type Documento = FichaNc["documentos"][number];
/** Reserva la fila y escribe el fichero, ya comprobados. Devuelve el documento y lo que hay que anotar. */
export type GuardarDocumento = (
  trx: Transaction<Database>,
  nc: number,
  dueno: Dueno,
  titulo: string,
  fichero: File,
) => Promise<{ documento: Documento; entrada: Omit<EntradaHistorial, "persona"> }>;

/** Un fichero que se acaba de escribir y el documento que lo nombra. */
export type Escrito = { id: number; nombre: string; subcarpeta?: Subcarpeta | undefined };

/** Borra el fichero que se acaba de escribir, salvo que su fila haya quedado confirmada aunque se avisara de un fallo. */
export async function deshacer(
  carpeta: Carpeta,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  donde: TablaDocumentos,
  { id, nombre, subcarpeta }: Escrito,
): Promise<void> {
  try {
    const { rows } = await sql`SELECT 1 FROM ${tabla(donde)}
      WHERE iddocumento = ${id} AND nombreanexo = ${nombre}`.execute(db);
    if (rows.length === 0) await borrarFichero(carpeta, nombre, subcarpeta);
  } catch (error) {
    log.error({ err: error, documento: id }, "Orphan document file could not be removed");
  }
}

/** Lo que se responde a un fallo del almacén, con ese texto si no es que falta la carpeta; otro error sigue su camino. */
export function falloDelAlmacen(error: unknown, log: FastifyBaseLogger, texto: string): Respuesta {
  if (!(error instanceof ErrorAlmacenAnexos)) throw error;
  log.error({ err: error, causa: error.causa }, "Document file could not be written");
  return error.causa === "raiz-inexistente" ? rechazo(503, SIN_ALMACEN) : rechazo(502, texto);
}

/** Escribe el fichero, ya comprobado, de la fila `id`. Si ya hay uno con ese nombre, falla sin tocarlo. */
export type Almacenar = (
  id: number,
  nombre: string,
  fichero: File,
  subcarpeta?: Subcarpeta,
) => Promise<void>;

/**
 * Una escritura que guarda un fichero dentro de su transacción (D-39): la fila, el fichero, el histórico y la
 * confirmación, en ese orden. Si algo falla después de escribirlo, también al confirmar, se borra ese fichero y ninguno
 * más. Si el proceso muere en medio queda un fichero sin fila: no estorba, porque su nombre no se repite.
 */
export async function almacenando(
  carpeta: Carpeta | undefined,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  fichero: File | undefined,
  donde: TablaDocumentos,
  escritura: (almacenar: Almacenar) => Promise<Respuesta>,
): Promise<Respuesta> {
  if (!carpeta) return rechazo(503, SIN_ALMACEN);
  if (fichero && fichero.size > carpeta.maxBytes) {
    return rechazo(413, MENSAJES_DOCUMENTO.demasiadoGrande(carpeta.maxBytes));
  }
  let escrito: Escrito | undefined;
  try {
    return await escritura(async (id, nombre, elegido, subcarpeta) => {
      const contenido = Readable.fromWeb(elegido.stream() as ReadableStream);
      await carpeta.almacen.guardar(claveDe(nombre, subcarpeta), contenido);
      escrito = { id, nombre, subcarpeta };
    });
  } catch (error) {
    if (escrito) await deshacer(carpeta, db, log, donde, escrito);
    return falloDelAlmacen(error, log, NO_GUARDADO);
  }
}

/**
 * El nombre del fichero como lo entiende Windows: sin carpeta, mayúsculas ni los puntos y espacios del final. Una tilde
 * se puede guardar de dos formas: aquí son la misma.
 */
export const comparable = (columna: unknown) =>
  sql`lower(regexp_replace(regexp_replace(normalize(${columna}, NFC), '^.*[\\\\/]', ''), '[. ]+$', ''))`;

/** Con su tarea todavía: pasa a la NC ese documento, con ese título. */
export type Trasladar = (
  trx: Transaction<Database>,
  nc: number,
  documento: { id: number; titulo: string },
) => Promise<void>;

/** Lo que cambia entre los documentos de una NC de proyecto y los de una de auditoría. */
export type ClaseDocumentos = {
  tabla: TablaDocumentos;
  /** Cómo acaban los títulos de su histórico. */
  deQue: string;
  /** Lo que se bloquea antes que la NC cuando se escribe o se borra un documento. */
  bloquear(trx: Transaction<Database>, nc: number): Promise<void>;
  /** Crea la fila, ya comprobada, y dice cómo se llama su fichero, sin la extensión, y dónde va. */
  crear(trx: Transaction<Database>, nc: number, dueno: Dueno, titulo: string): Promise<Escrito>;
  /** Al cambiar un título, con cuáles tampoco se puede repetir, además de los de la NC y sus tareas. */
  otrosAlCambiar?(nc: number): Titulos;
  /** Con su fila todavía: las carpetas de su fichero, de fuera adentro. */
  ubicar(trx: Transaction<Database>, id: number): Promise<string[]>;
  /** Con su fila ya eliminada y confirmada: si otro documento usa ese fichero de esas carpetas. */
  estaCompartido(db: Kysely<Database>, nombre: string, carpetas: string[]): Promise<boolean>;
  /** Una escritura que pasa a la NC los documentos de las tareas que borra: todo o nada, también con sus ficheros. */
  trasladando(
    carpeta: Carpeta | undefined,
    db: Kysely<Database>,
    log: FastifyBaseLogger,
    escritura: (trasladar: Trasladar) => Promise<Respuesta>,
  ): Promise<Respuesta>;
};

export const DOCUMENTOS_PROYECTO: ClaseDocumentos = {
  tabla: "tbncdocumentos",
  deQue: "Proyecto",
  // Todos están en la misma carpeta: no depende de nada que pueda cambiar.
  bloquear: async () => undefined,
  crear: async (trx, nc, dueno, titulo) => {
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
    return { id, nombre: `${codigo}${deTarea}_w${id}` };
  },
  ubicar: async () => [],
  /*
   * Lo usa otro documento, de proyecto o de auditoría. Los de auditoría están en otra carpeta configurada, pero desde aquí
   * no se puede saber si las dos son la misma o si una ruta guardada lleva de una a otra: basta con que coincida el nombre.
   * Equivocarse así deja un fichero de más; al revés, borraría el de otro.
   */
  estaCompartido: async (db, nombre) => {
    const { rows } = await sql<{ compartido: boolean }>`SELECT EXISTS (
        SELECT 1 FROM noconformidades_legacy.tbncdocumentos d
        WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`${nombre}::text`)}
      ) OR EXISTS (
        SELECT 1 FROM noconformidades_legacy.tbdocumentosauditorias d
        WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`${nombre}::text`)}
      ) AS compartido`.execute(db);
    return rows[0]?.compartido === true;
  },
  // Siguen diciendo de qué tarea eran, y el fichero no se mueve: están todos en la misma carpeta.
  trasladando: (_carpeta, _db, _log, escritura) =>
    escritura(async (trx, nc, { id, titulo }) => {
      await sql`UPDATE noconformidades_legacy.tbncdocumentos
        SET idnoconformidad = ${nc}, documento = ${titulo} WHERE iddocumento = ${id}`.execute(trx);
    }),
};

/** Lo mismo, para un documento de una NC o de una tarea: `guardar` escribe también su fila. */
export const conFichero = (
  carpeta: Carpeta | undefined,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  fichero: File | undefined,
  { tabla: donde, deQue, crear }: ClaseDocumentos,
  escritura: (guardar: GuardarDocumento) => Promise<Respuesta>,
): Promise<Respuesta> =>
  almacenando(carpeta, db, log, fichero, donde, (almacenar) =>
    escritura(async (trx, nc, dueno, titulo, elegido) => {
      const { id, nombre, subcarpeta } = await crear(trx, nc, dueno, titulo);
      const archivo = `${nombre}.${partesDe(elegido.name).extension}`;
      await sql`UPDATE ${tabla(donde)} SET nombreanexo = ${archivo}
        WHERE iddocumento = ${id}`.execute(trx);
      await almacenar(id, archivo, elegido, subcarpeta);
      // DO:244-246: solo el título, pero aquí sí consta de qué NC o tarea es (D-41). En auditoría, el Access no
      // anota nada: hacerlo es una mejora de la web.
      const que = dueno.de === "idnc" ? "NC" : "AR";
      const entrada = { ...dueno, titulo: `Alta de Documento de ${que} de ${deQue}`, linea: null };
      return { documento: { id, titulo, archivo }, entrada };
    }),
  );
