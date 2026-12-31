import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyBaseLogger } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
import { CARPETAS, DE_AUDITORIA, SIN_ALMACEN } from "./documentos.js";
import type { Respuesta } from "./edicion-proyecto.js";
import {
  borrarFichero,
  type Carpeta,
  type ClaseDocumentos,
  COLUMNA,
  claveDe,
  comparable,
  deshacer,
  type Escrito,
  estaMontada,
  falloDelAlmacen,
  partesDe,
  titulosDeAuditoria,
} from "./fichero-proyecto.js";

/*
 * Dónde está el fichero de un documento de auditoría, quién más lo usa y cómo pasa a la carpeta de la NC el de una tarea
 * que se borra, o a la del número nuevo los de la NC que lo cambia. La carpeta es la misma que al descargarlo:
 * `CARPETAS`, de documentos.ts. Las citas `fichero:línea` son del código del Access.
 */

/** La carpeta como la entiende Windows: sin distinguir mayúsculas ni los puntos y espacios del final de cada nombre. */
const carpetaComparable = (ruta: RawBuilder<unknown>) =>
  sql`lower(regexp_replace(${ruta}, '[. ]+(/|$)', '\\1', 'g'))`;

/**
 * De esos ficheros de una carpeta, con sus filas ya eliminadas, los que usa otro documento: uno de auditoría de esa misma
 * carpeta, que comparten las NC del mismo número y las tareas del mismo número; uno que lleve una ruta, que podría llegar
 * a ella, o uno de proyecto, como al eliminar uno de estos. Equivocarse así deja un fichero de más; al revés, borraría el
 * de otro.
 */
export async function leerCompartidos(
  db: Kysely<Database>,
  carpetas: string[],
  nombres: string[],
): Promise<string[]> {
  const { rows } = await sql<{ nombre: string }>`
    SELECT v.nombre FROM unnest(${nombres}::text[]) AS v (nombre)
    WHERE EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbncdocumentos d
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
    ) OR EXISTS (
      SELECT 1 ${DE_AUDITORIA}
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
        AND (${carpetaComparable(sql`array_to_string(${CARPETAS}, '/', '')`)}
            = ${carpetaComparable(sql`${carpetas.join("/")}::text`)}
          OR d.nombreanexo ~ '[\\\\/]')
    )`.execute(db);
  return rows.map((r) => r.nombre);
}

/** Las carpetas del documento, de fuera adentro. Un nombre que falta queda vacío, y ahí no se escribe ni se borra. */
async function leerCarpetas(trx: Transaction<Database>, id: number): Promise<string[]> {
  const { rows } = await sql<{ carpetas: (string | null)[] }>`
    SELECT ${CARPETAS} AS carpetas ${DE_AUDITORIA} WHERE d.iddocumento = ${id}`.execute(trx);
  if (!rows[0]) throw new Error("Falta el documento");
  return rows[0].carpetas.map((nombre) => nombre ?? "");
}

const NO_COPIADO =
  "No se ha podido copiar un fichero a la carpeta de la no conformidad. No se ha borrado nada.";
const NO_MOVIDO =
  "No se han podido pasar los documentos a la carpeta del número nuevo. No se ha guardado nada.";
const SIN_FICHERO =
  "Estos documentos se conservan, pero no se ha encontrado su fichero en la carpeta de anexos";
const NO_QUITADO =
  "El fichero de estos documentos se ha copiado a la carpeta de la no conformidad, pero no se ha podido quitar de la de su tarea";

/**
 * Copia el fichero del documento `id` a `carpetas`, con el nombre que tendría allí si se añadiera ahora, y comprueba que
 * ha llegado entero. Nunca sustituye a otro: si ese nombre está cogido, lleva detrás un número. `alCopiar` recibe el nombre
 * en cuanto existe la copia, antes de comprobarla. Sin nombre, es que no había fichero, con el mismo criterio que al
 * descargarlo (documentos.ts).
 */
export async function copiarFichero(
  almacen: PuertoAlmacenAnexos,
  id: number,
  origen: { nombre: string; subcarpeta: string[] },
  carpetas: string[],
  alCopiar: (nombre: string) => void,
): Promise<string | undefined> {
  const { extension } = partesDe(origen.nombre);
  for (let n = 1; ; n++) {
    let leido: Awaited<ReturnType<PuertoAlmacenAnexos["leer"]>>;
    try {
      leido = await almacen.leer(claveDe(origen.nombre, origen.subcarpeta));
    } catch (error) {
      const falta =
        error instanceof ErrorAlmacenAnexos &&
        (error.causa === "no-existe" || error.causa === "clave-invalida");
      if (falta) return undefined;
      throw error;
    }
    // Si no se puede abrir, falla antes de que el almacén lo escuche: sin esto se pararía el servidor.
    leido.flujo.on("error", () => undefined);
    const nombre = `${carpetas.at(-1)}_w${id}${n === 1 ? "" : `_${n}`}${extension && `.${extension}`}`;
    const clave = claveDe(nombre, carpetas);
    try {
      await almacen.guardar(clave, leido.flujo);
    } catch (error) {
      if (error instanceof ErrorAlmacenAnexos && error.causa === "ya-existe") continue;
      throw error;
    } finally {
      leido.flujo.destroy();
    }
    alCopiar(nombre);
    const copia = await almacen.leer(clave);
    copia.flujo.on("error", () => undefined).destroy();
    if (copia.bytes !== leido.bytes) {
      throw new ErrorAlmacenAnexos("error-escritura", "La copia del anexo no está entera.");
    }
    return nombre;
  }
}

type Origen = { nombre: string; subcarpeta: string[] };
type Copia = Escrito & { titulo: string; origen: Origen };
/** Con su fila ya cambiada: copia el fichero del documento desde `origen` a la carpeta que le toca ahora. */
type Mover = (
  trx: Transaction<Database>,
  documento: { id: number; titulo: string },
  origen: Origen,
) => Promise<void>;

/**
 * Una escritura que cambia de carpeta documentos: primero se copia cada fichero; si algo falla, también al confirmar, se
 * quitan las copias y nunca los originales. Estos se quitan ya confirmado, si no los usa nadie más.
 */
async function moviendo(
  carpeta: Carpeta | undefined,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  noCopiado: string,
  escritura: (mover: Mover) => Promise<Respuesta>,
): Promise<{ respuesta: Respuesta; sinFichero: string[]; sinQuitar: string[] }> {
  const copias: Copia[] = [];
  const sinFichero: string[] = [];
  const sinQuitar: string[] = [];
  let respuesta: Respuesta;
  try {
    respuesta = await escritura(async (trx, { id, titulo }, origen) => {
      if (!origen.nombre) return;
      if (!carpeta || !(await estaMontada(carpeta))) {
        throw new ErrorAlmacenAnexos("raiz-inexistente", SIN_ALMACEN);
      }
      const subcarpeta = await leerCarpetas(trx, id);
      const nuevo = await copiarFichero(carpeta.almacen, id, origen, subcarpeta, (copiado) => {
        copias.push({ id, nombre: copiado, subcarpeta, titulo, origen });
      });
      if (nuevo === undefined) {
        sinFichero.push(titulo);
        return;
      }
      await sql`UPDATE noconformidades_legacy.tbdocumentosauditorias SET nombreanexo = ${nuevo}
        WHERE iddocumento = ${id}`.execute(trx);
    });
  } catch (error) {
    if (carpeta) {
      for (const copia of copias) await deshacer(carpeta, db, log, "tbdocumentosauditorias", copia);
    }
    return { respuesta: falloDelAlmacen(error, log, noCopiado), sinFichero, sinQuitar };
  }
  if (respuesta.estado !== 200) return { respuesta, sinFichero, sinQuitar };

  for (const { id, titulo, origen } of copias) {
    try {
      // Se mira ahora, uno a uno: el Access no espera a la web. Queda un instante entre mirar y borrar que no se puede
      // cerrar desde aquí.
      const compartidos = await leerCompartidos(db, origen.subcarpeta, [origen.nombre]);
      if (carpeta && compartidos.length === 0) {
        await borrarFichero(carpeta, origen.nombre, origen.subcarpeta);
      }
    } catch (error) {
      sinQuitar.push(titulo);
      log.error({ err: error, documento: id }, "Moved document file could not be removed");
    }
  }
  return { respuesta, sinFichero, sinQuitar };
}

/** Cada documento pasa a ser solo de la NC (D-61): la clave ajena borraría el que siguiera nombrando a su tarea. */
const trasladando: ClaseDocumentos["trasladando"] = async (carpeta, db, log, escritura) => {
  const { respuesta, sinFichero, sinQuitar } = await moviendo(
    carpeta,
    db,
    log,
    NO_COPIADO,
    (mover) =>
      escritura(async (trx, nc, { id, titulo }) => {
        const deTarea = await leerCarpetas(trx, id);
        const { rows } = await sql<{ nombre: string }>`
          UPDATE noconformidades_legacy.tbdocumentosauditorias
          SET idnoconformidad = ${nc}, idaccionrealizada = NULL, documento = ${titulo}
          WHERE iddocumento = ${id} RETURNING coalesce(nombreanexo, '') AS nombre`.execute(trx);
        const nombre = rows[0]?.nombre ?? "";
        await mover(trx, { id, titulo }, { nombre, subcarpeta: deTarea });
      }),
  );
  if (respuesta.estado !== 200) return respuesta;
  const avisos = [
    ...(sinFichero.length > 0 ? [`${SIN_FICHERO}: ${sinFichero.join(", ")}.`] : []),
    ...(sinQuitar.length > 0 ? [`${NO_QUITADO}: ${sinQuitar.join(", ")}.`] : []),
  ];
  return { estado: 200, cuerpo: { ...respuesta.cuerpo, aviso: avisos.join(" ") || null } };
};

/** Hace `cambio`, que da otro número a la NC, y pasa a su carpeta nueva sus ficheros y los de sus tareas. */
export type CambiarCarpeta = <T>(
  trx: Transaction<Database>,
  nc: number,
  cambio: () => Promise<T>,
) => Promise<T>;

/** El que no tenía fichero sigue igual, y el original que no se puede quitar solo queda en el registro. */
export const cambiandoCarpeta = async (
  carpeta: Carpeta | undefined,
  db: Kysely<Database>,
  log: FastifyBaseLogger,
  escritura: (cambiarCarpeta: CambiarCarpeta) => Promise<Respuesta>,
): Promise<Respuesta> => {
  const { respuesta } = await moviendo(carpeta, db, log, NO_MOVIDO, (mover) =>
    escritura(async (trx, nc, cambio) => {
      const { rows } = await sql<{ id: number; titulo: string } & Origen>`
        SELECT d.iddocumento AS id, coalesce(d.documento, '') AS titulo,
          coalesce(d.nombreanexo, '') AS nombre, array_replace(${CARPETAS}, NULL, '') AS subcarpeta
        ${DE_AUDITORIA} WHERE n.id = ${nc} ORDER BY d.iddocumento`.execute(trx);
      const hecho = await cambio();
      for (const { id, titulo, ...origen } of rows) await mover(trx, { id, titulo }, origen);
      return hecho;
    }),
  );
  return respuesta;
};

export const DOCUMENTOS_AUDITORIA: ClaseDocumentos = {
  tabla: "tbdocumentosauditorias",
  deQue: "Auditoría",
  // Su auditoría, siempre antes que la NC, como al darla de alta y al cambiar su tipo: nadie espera a quien le espera a
  // él, y mientras tanto no cambian ni el nombre de la auditoría ni el número de la NC, de los que sale la carpeta.
  // Sin bloquear su clave: quien guarda dos veces la NC en una transacción la vuelve a comprobar, y esperaría aquí.
  bloquear: async (trx, nc) => {
    await sql`SELECT 1 FROM noconformidades_legacy.tbauditorias WHERE idauditoria = (
      SELECT n.idauditoria FROM noconformidades_legacy.tbnoconformidadesauditoria n
      WHERE n.id = ${nc}) FOR NO KEY UPDATE`.execute(trx);
  },
  crear: async (trx, _nc, { de, id: dueno }, titulo) => {
    // DocumentoAuditoriaOperaciones.cls:62-77. Nadie da valor a `idauditoriaresultante`.
    const { rows } = await sql<{ id: number }>`
      INSERT INTO noconformidades_legacy.tbdocumentosauditorias (${sql.ref(COLUMNA[de])}, documento)
      VALUES (${dueno}, ${titulo}) RETURNING iddocumento AS id`.execute(trx);
    if (!rows[0]) throw new Error("No se ha creado el documento");
    const { id } = rows[0];
    const subcarpeta = await leerCarpetas(trx, id);
    // DocumentoAuditoria.cls:495 y 558, con el identificador en vez del ordinal: no se repite (D-59). Empieza como su
    // carpeta: `NC01_w7`, `AR01_w8`.
    return { id, nombre: `${subcarpeta.at(-1)}_w${id}`, subcarpeta };
  },
  // Form_FormNCAuditoriaDocumentos.cls:386 y DocumentoAuditoriaOperaciones.cls:222. Al añadir uno no los mira (:123).
  otrosAlCambiar: (nc) =>
    titulosDeAuditoria(sql`(SELECT n.idauditoria
      FROM noconformidades_legacy.tbnoconformidadesauditoria n WHERE n.id = ${nc})`),
  ubicar: leerCarpetas,
  estaCompartido: async (db, nombre, carpetas) =>
    (await leerCompartidos(db, carpetas, [nombre])).length > 0,
  trasladando,
};
