import { stat } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import pg from "pg";
import { z } from "zod";
import {
  baseDocumentoSchema,
  type DocumentoCambiado,
  type DocumentoEliminado,
  edicionDocumentoSchema,
  MENSAJES_DOCUMENTO,
} from "../shared/documentos-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { noValida } from "./acciones-proyecto.js";
import type { Database } from "./db.js";
import { SIN_ALMACEN } from "./documentos.js";
import {
  BORRADA,
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { DOCUMENTO, ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import {
  aceptarFormularios,
  borrarFichero,
  type Carpeta,
  comprobarDocumento,
  conFichero,
  type Documento,
  type Dueno,
  ficheroDe,
  textoDe,
} from "./fichero-proyecto.js";
import {
  anotarHistorial,
  type EntradaHistorial,
  type FilaNc,
  leerNcBloqueada,
  textoHistorialDocumento,
} from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * Añadir, cambiar de título y eliminar documentos de una no conformidad de proyecto y de sus tareas. Las citas
 * `fichero:línea` son del código del Access y «DO» es DocumentoProyectoOperaciones.cls. No cambian ningún estado.
 */

const RUTA = "/api/nc-proyecto/:id/documentos";
const RUTA_TAREA = "/api/nc-proyecto/:id/tareas/:tarea/documentos";
const RUTA_DOCUMENTO = "/api/nc-proyecto/:id/documentos/:documento";

const ULTIMA_EVIDENCIA =
  "Es la única evidencia de una tarea terminada. Añada otra antes de eliminar esta.";
const COMPARTIDO = "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.";
const FICHERO_NO_ELIMINADO =
  "El documento se ha eliminado, pero su fichero no se ha podido borrar de la carpeta de anexos.";
const SIN_LA_BASE: Respuesta = { estado: 400, cuerpo: { error: PETICION_NO_VALIDA, campos: {} } };

/** Por qué no se pueden cambiar sus documentos ni los de sus tareas (D-43). */
function impedimento(nc: FilaNc): string | undefined {
  if (nc.borrado !== 0) return BORRADA;
  // Form_FormNCProyectoDocumentos.cls:40-44 y 129-137. Si la original ya no existe, es como si no estuviera vinculada.
  const original = nc.codigonoconformidadasociada;
  if (original === null) return undefined;
  return `Está vinculada a ${original}: los documentos son los de la original y se cambian allí.`;
}

/** Lo ya escrito, con lo que se anota, o el rechazo. */
type Escrita = Respuesta & { entrada?: Omit<EntradaHistorial, "persona"> };

/** Con la NC bloqueada: escribe y lo anota, todo o nada. */
async function escribir(
  db: Kysely<Database>,
  id: number,
  persona: number,
  cambio: (trx: Transaction<Database>, nc: FilaNc) => Promise<Escrita>,
): Promise<Respuesta> {
  try {
    return await enTransaccion(db, [], async (trx) => {
      const nc = await leerNcBloqueada(trx, id);
      if (!nc) return rechazo(404, NO_EXISTE);
      const motivo = impedimento(nc);
      if (motivo) return rechazo(409, motivo);
      const { entrada, ...respuesta } = await cambio(trx, nc);
      if (entrada) await anotarHistorial(trx, { persona, ...entrada });
      return respuesta;
    });
  } catch (error) {
    // El Access, que no bloquea la NC, puede haber guardado a la vez uno con ese título.
    const repetido = error instanceof pg.DatabaseError && error.constraint === "tbncdocumentos_sec";
    if (repetido) return noValida({ titulo: MENSAJES_DOCUMENTO.repetido });
    throw error;
  }
}

type Guardado = Documento & {
  nombreanexo: string | null;
  deLaNc: boolean;
  /** Su tarea, si existe: el de una eliminada puede seguir nombrándola, y entonces es de la NC. */
  tarea: number | null;
  textoTarea: string | null;
  unicaEvidencia: boolean;
};

/** El documento, bloqueado; `undefined` si no existe o no es de esa NC ni de una de sus tareas. */
async function leerDocumento(
  trx: Transaction<Database>,
  nc: number,
  id: number,
): Promise<Guardado | undefined> {
  const { rows } = await sql<Guardado>`
    SELECT ${DOCUMENTO}, d.nombreanexo, d.idnoconformidad IS NOT NULL AS "deLaNc",
      t.idaccionrealizada AS tarea, t.accionrealizada AS "textoTarea",
      -- DO:35-45.
      t.fechafinreal IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM noconformidades_legacy.tbncdocumentos o
        WHERE o.idaccionrealizada = t.idaccionrealizada AND o.iddocumento <> d.iddocumento
      ) AS "unicaEvidencia"
    FROM noconformidades_legacy.tbncdocumentos d
    LEFT JOIN noconformidades_legacy.tbncaccionesrealizadas t
      ON t.idaccionrealizada = d.idaccionrealizada
    LEFT JOIN noconformidades_legacy.tbncaccioncorrectivas a
      ON a.idaccioncorrectiva = t.idaccioncorrectiva
    WHERE d.iddocumento = ${id} AND coalesce(d.idnoconformidad, a.idnoconformidad) = ${nc}
    FOR UPDATE OF d`.execute(trx);
  return rows[0];
}

/** De quién es, como lo mira el Access: si lleva la NC, de ella (DO:53 y 97). */
const duenoDe = ({ deLaNc, tarea }: Guardado, nc: number): Dueno =>
  deLaNc || tarea === null ? { de: "idnc", id: nc } : { de: "idar", id: tarea };

/** Un cambio sobre un documento que sigue con el título que se miraba. */
const sobreDocumento =
  (
    id: number,
    base: string,
    cambio: (trx: Transaction<Database>, d: Guardado, dueno: Dueno, nc: FilaNc) => Promise<Escrita>,
  ) =>
  async (trx: Transaction<Database>, nc: FilaNc): Promise<Escrita> => {
    const idNc = Number(nc.idnoconformidad);
    const documento = await leerDocumento(trx, idNc, id);
    if (!documento) return rechazo(404, NO_EXISTE);
    const dueno = duenoDe(documento, idNc);
    const { titulo } = documento;
    if (titulo.trim() !== base.trim()) {
      const cuerpo: DocumentoCambiado = await conflicto(trx, dueno.id, { titulo }, dueno.de);
      return { estado: 409, cuerpo };
    }
    return cambio(trx, documento, dueno, nc);
  };

const cambiarTitulo = (id: number, base: string, nuevo: string) =>
  sobreDocumento(id, base, async (trx, { titulo, archivo }, dueno) => {
    // Form_FormNCProyectoDocumentos.cls:376: tampoco si solo cambian las mayúsculas.
    if (nuevo.toLowerCase() === titulo.trim().toLowerCase()) {
      return noValida({ titulo: MENSAJES_DOCUMENTO.igual });
    }
    const campos = await comprobarDocumento(trx, dueno, nuevo, undefined, id);
    if (campos.titulo) return noValida({ titulo: campos.titulo });
    // DO:299.
    await sql`UPDATE noconformidades_legacy.tbncdocumentos SET documento = ${nuevo}
      WHERE iddocumento = ${id}`.execute(trx);
    const que = dueno.de === "idnc" ? "NC" : "AR";
    return {
      estado: 200,
      cuerpo: { id, titulo: nuevo, archivo } satisfies Documento,
      entrada: {
        ...dueno,
        titulo: `Edición de Documento de ${que} de Proyecto`,
        linea: textoHistorialDocumento(titulo, nuevo),
      },
    };
  });

/**
 * El nombre del fichero como lo entiende Windows: sin carpeta, mayúsculas ni los puntos y espacios del final. Una tilde
 * se puede guardar de dos formas: aquí son la misma.
 */
const comparable = (columna: unknown) =>
  sql`lower(regexp_replace(regexp_replace(normalize(${columna}, NFC), '^.*[\\\\/]', ''), '[. ]+$', ''))`;

/**
 * Lo usa otro documento, de proyecto o de auditoría. Los de auditoría están en otra carpeta configurada, pero desde aquí
 * no se puede saber si las dos son la misma o si una ruta guardada lleva de una a otra: basta con que coincida el nombre.
 * Equivocarse así deja un fichero de más; al revés, borraría el de otro.
 */
async function estaCompartido(db: Kysely<Database>, id: number, nombre: string) {
  const { rows } = await sql<{ compartido: boolean }>`SELECT EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbncdocumentos d
      WHERE d.iddocumento <> ${id} AND ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`${nombre}::text`)}
    ) OR EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbdocumentosauditorias d
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`${nombre}::text`)}
    ) AS compartido`.execute(db);
  return rows[0]?.compartido === true;
}

export function registrarEscrituraDocumentos(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  carpeta: Carpeta | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      // También para cambiar el título o eliminar: sin la carpeta quedarían ficheros sin documento.
      const montada = carpeta && (await stat(carpeta.raiz).catch(() => undefined))?.isDirectory();
      if (!montada) return reply.code(503).send({ error: SIN_ALMACEN });
    });
    aceptarFormularios(rutas, carpeta);

    for (const url of [RUTA, RUTA_TAREA]) {
      rutas.post(url, async ({ identidad, params, body, log }, reply) => {
        if (!identidad || !db) throw new Error("Falta la identidad o la base de datos");
        const ids = z.object({ id: idSchema, tarea: idSchema.optional() }).safeParse(params);
        if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
        const { id, tarea } = ids.data;
        const formulario = body instanceof FormData ? body : new FormData();
        const titulo = textoDe(formulario, "titulo").trim();
        const elegido = ficheroDe(formulario, "fichero");
        const { estado, cuerpo } = await conFichero(carpeta, db, log, elegido, (guardar) =>
          escribir(db, id, firmante(identidad), async (trx) => {
            if (tarea !== undefined) {
              const { rows } = await sql`SELECT 1
                FROM noconformidades_legacy.tbncaccionesrealizadas t
                JOIN noconformidades_legacy.tbncaccioncorrectivas a USING (idaccioncorrectiva)
                WHERE t.idaccionrealizada = ${tarea} AND a.idnoconformidad = ${id}`.execute(trx);
              if (rows.length === 0) return rechazo(404, NO_EXISTE);
            }
            const dueno: Dueno =
              tarea === undefined ? { de: "idnc", id } : { de: "idar", id: tarea };
            const campos = await comprobarDocumento(trx, dueno, titulo, elegido);
            if (!elegido) campos.fichero = MENSAJES_DOCUMENTO.sinFichero;
            if (!elegido || Object.keys(campos).length > 0) return noValida(campos);
            const { documento, entrada } = await guardar(trx, id, dueno, titulo, elegido);
            return { estado: 201, cuerpo: documento, entrada };
          }),
        );
        return reply.code(estado).send(cuerpo);
      });
    }

    const idsDocumento = z.object({ id: idSchema, documento: idSchema });

    rutas.put(RUTA_DOCUMENTO, async ({ identidad, params, body }, reply) => {
      if (!identidad || !db) throw new Error("Falta la identidad o la base de datos");
      const ids = idsDocumento.safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const { data } = edicionDocumentoSchema.safeParse(body);
      const { estado, cuerpo } = data
        ? await escribir(
            db,
            ids.data.id,
            firmante(identidad),
            cambiarTitulo(ids.data.documento, data.base, data.titulo.trim()),
          )
        : SIN_LA_BASE;
      return reply.code(estado).send(cuerpo);
    });

    rutas.delete(RUTA_DOCUMENTO, async ({ identidad, params, body, log }, reply) => {
      if (!identidad || !db || !carpeta)
        throw new Error("Falta la identidad, la base o la carpeta");
      const ids = idsDocumento.safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const { data } = baseDocumentoSchema.safeParse(body);
      if (!data) return reply.code(SIN_LA_BASE.estado).send(SIN_LA_BASE.cuerpo);
      const id = ids.data.documento;
      let nombre = "";
      let compartido = false;
      const eliminar = sobreDocumento(id, data.base, async (trx, documento, dueno, nc) => {
        if (documento.unicaEvidencia) return rechazo(409, ULTIMA_EVIDENCIA);
        nombre = documento.nombreanexo ?? "";
        compartido = nombre !== "" && (await estaCompartido(trx, id, nombre));
        await sql`DELETE FROM noconformidades_legacy.tbncdocumentos
          WHERE iddocumento = ${id}`.execute(trx);
        // DO:53-59, aquí con la NC o la tarea de la que era (D-41).
        const deQuien =
          dueno.de === "idnc"
            ? `de NC:${nc.codigonoconformidad}`
            : `AR:${documento.textoTarea ?? ""}`;
        const titulo = `Eliminación de Documento; ${documento.titulo} ${deQuien}`;
        return { estado: 200, cuerpo: {}, entrada: { ...dueno, titulo, linea: null } };
      });
      const { estado, cuerpo } = await escribir(db, ids.data.id, firmante(identidad), eliminar);
      if (estado !== 200) return reply.code(estado).send(cuerpo);

      // Ya confirmado: pase lo que pase con el fichero, el documento no vuelve.
      if (compartido)
        return { ficheroEliminado: false, aviso: COMPARTIDO } satisfies DocumentoEliminado;
      try {
        // Que ya no esté, o que nunca tuviera, no es un error (DO:50).
        if (nombre !== "") {
          // El Access no bloquea la NC: se mira otra vez, ya confirmado, por si acaba de guardar otro con ese nombre. Queda
          // un instante entre mirar y borrar que no se puede cerrar desde aquí.
          if (await estaCompartido(db, id, nombre)) {
            return { ficheroEliminado: false, aviso: COMPARTIDO } satisfies DocumentoEliminado;
          }
          await borrarFichero(carpeta, nombre);
        }
      } catch (error) {
        log.error({ err: error, documento: id }, "Deleted document file could not be removed");
        const respuesta: DocumentoEliminado = {
          ficheroEliminado: false,
          aviso: FICHERO_NO_ELIMINADO,
        };
        return respuesta;
      }
      return { ficheroEliminado: true, aviso: null } satisfies DocumentoEliminado;
    });
  });
}
