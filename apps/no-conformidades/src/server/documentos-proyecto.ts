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
import { type ClaseNc, type FilaComun, NC_PROYECTO } from "./clase-nc.js";
import { confirmadoEn, impedida, sinConfirmar } from "./confirmar.js";
import type { Database } from "./db.js";
import { SIN_ALMACEN } from "./documentos.js";
import {
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { DOCUMENTO, ID_NO_VALIDO, NO_EXISTE, tabla } from "./ficha-comun.js";
import {
  aceptarFormularios,
  borrarFichero,
  type Carpeta,
  comprobarDocumento,
  conFichero,
  type Documento,
  type Dueno,
  EN_LA_NC,
  estaMontada,
  ficheroDe,
  textoDe,
  titulosDeNc,
} from "./fichero-proyecto.js";
import { anotarHistorial, type EntradaHistorial, textoHistorialDocumento } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * Añadir, cambiar de título y eliminar documentos de una no conformidad, de serie de proyecto, y de sus tareas; lo que
 * cambia en una de auditoría está en clase-nc.ts y fichero-auditoria.ts. Las citas `fichero:línea` son del código del
 * Access y «DO» es DocumentoProyectoOperaciones.cls. No cambian ningún estado.
 */

const ULTIMA_EVIDENCIA =
  "Es la única evidencia de una tarea terminada. Añada otra antes de eliminar esta.";
const SIN_EVIDENCIA =
  "Es la única evidencia de una tarea terminada. Si la elimina, la tarea se queda sin ninguna y sigue terminada.";
export const COMPARTIDO =
  "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.";
export const FICHERO_NO_ELIMINADO =
  "El documento se ha eliminado, pero su fichero no se ha podido borrar de la carpeta de anexos.";
export const SIN_LA_BASE: Respuesta = {
  estado: 400,
  cuerpo: { error: PETICION_NO_VALIDA, campos: {} },
};

/** Lo ya escrito, con lo que se anota, o el rechazo. */
type Escrita = Respuesta & { entrada?: Omit<EntradaHistorial, "persona"> };

/** Con la NC bloqueada: escribe y lo anota, todo o nada. */
async function escribir(
  db: Kysely<Database>,
  clase: ClaseNc,
  id: number,
  persona: number,
  cambio: (trx: Transaction<Database>, nc: FilaComun) => Promise<Escrita>,
): Promise<Respuesta> {
  try {
    return await enTransaccion(db, [], async (trx) => {
      await clase.documentos.bloquear(trx, id);
      const nc = await clase.leer(trx, id);
      if (!nc) return rechazo(404, NO_EXISTE);
      const motivo = clase.sinDocumentos(nc);
      if (motivo) return rechazo(409, motivo);
      const { entrada, ...respuesta } = await cambio(trx, nc);
      if (entrada) await anotarHistorial(trx, { persona, ...entrada, log: clase.origen.log });
      return respuesta;
    });
  } catch (error) {
    // El Access, que no bloquea la NC, puede haber guardado a la vez uno con ese título.
    const repetido = error instanceof pg.DatabaseError && error.constraint === "tbncdocumentos_sec";
    if (repetido) return noValida({ titulo: MENSAJES_DOCUMENTO.repetido(EN_LA_NC) });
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
  { origen: { documentos, tareas, acciones, clave } }: ClaseNc,
  nc: number,
  id: number,
): Promise<Guardado | undefined> {
  const { rows } = await sql<Guardado>`
    SELECT ${DOCUMENTO}, d.nombreanexo, d.idnoconformidad IS NOT NULL AS "deLaNc",
      t.idaccionrealizada AS tarea, t.accionrealizada AS "textoTarea",
      -- DO:35-45.
      t.fechafinreal IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM ${tabla(documentos)} o
        WHERE o.idaccionrealizada = t.idaccionrealizada AND o.iddocumento <> d.iddocumento
      ) AS "unicaEvidencia"
    FROM ${tabla(documentos)} d
    LEFT JOIN ${tabla(tareas)} t ON t.idaccionrealizada = d.idaccionrealizada
    LEFT JOIN ${tabla(acciones)} a ON a.idaccioncorrectiva = t.idaccioncorrectiva
    WHERE d.iddocumento = ${id}
      AND coalesce(d.idnoconformidad, ${sql.ref(`a.${clave}`)}) = ${nc}
    FOR UPDATE OF d`.execute(trx);
  return rows[0];
}

/** De quién es, como lo mira el Access: si lleva la NC, de ella (DO:53 y 97). */
const duenoDe = ({ deLaNc, tarea }: Guardado, nc: number): Dueno =>
  deLaNc || tarea === null ? { de: "idnc", id: nc } : { de: "idar", id: tarea };

/** Un cambio sobre un documento que sigue con el título que se miraba. */
const sobreDocumento =
  (
    clase: ClaseNc,
    { id: idNc, documento: id }: { id: number; documento: number },
    base: string,
    confirmado: string,
    cambio: (
      trx: Transaction<Database>,
      d: Guardado,
      dueno: Dueno,
      nc: FilaComun,
    ) => Promise<Escrita>,
  ) =>
  async (trx: Transaction<Database>, nc: FilaComun): Promise<Escrita> => {
    const documento = await leerDocumento(trx, clase, idNc, id);
    if (!documento) return rechazo(404, NO_EXISTE);
    const dueno = duenoDe(documento, idNc);
    const deTarea = dueno.de === "idar";
    const motivo = nc.borrado !== 0 && deTarea ? clase.sinAcciones(nc) : undefined;
    const rechazada = impedida(clase, nc, "acciones", motivo, deTarea ? confirmado : undefined);
    if (rechazada) return rechazada;
    const { titulo } = documento;
    if (titulo.trim() !== base.trim()) {
      const { log } = clase.origen;
      const ahora = { titulo };
      const cuerpo: DocumentoCambiado = await conflicto(
        trx,
        dueno.id,
        ahora,
        dueno.de,
        undefined,
        log,
      );
      return { estado: 409, cuerpo };
    }
    return cambio(trx, documento, dueno, nc);
  };

const cambiarTitulo = (
  clase: ClaseNc,
  ids: { id: number; documento: number },
  base: string,
  nuevo: string,
  confirmado: string,
) =>
  sobreDocumento(clase, ids, base, confirmado, async (trx, { id, titulo, archivo }, dueno) => {
    const { tabla: donde, deQue } = clase.documentos;
    // Form_FormNCProyectoDocumentos.cls:376: tampoco si solo cambian las mayúsculas.
    if (nuevo.toLowerCase() === titulo.trim().toLowerCase()) {
      return noValida({ titulo: MENSAJES_DOCUMENTO.igual });
    }
    const suyos = titulosDeNc(clase.origen, ids.id);
    const mas = clase.documentos.otrosAlCambiar?.(ids.id);
    const otros = mas ? sql`${suyos} UNION ALL ${mas}` : suyos;
    const campos = await comprobarDocumento(trx, otros, nuevo, undefined, id);
    if (campos.titulo) return noValida({ titulo: campos.titulo });
    // DO:299.
    await sql`UPDATE ${tabla(donde)} SET documento = ${nuevo}
      WHERE iddocumento = ${id}`.execute(trx);
    const que = dueno.de === "idnc" ? "NC" : "AR";
    return {
      estado: 200,
      cuerpo: { id, titulo: nuevo, archivo } satisfies Documento,
      entrada: {
        ...dueno,
        titulo: `Edición de Documento de ${que} de ${deQue}`,
        linea: textoHistorialDocumento(titulo, nuevo),
      },
    };
  });

/**
 * Como `rutasAcciones`. `rutas` no puede admitir ya formularios. Sin la base o sin la `carpeta` de los documentos de esa
 * clase, todas responden 503.
 */
export function rutasDocumentos(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
  carpeta: Carpeta | undefined,
): void {
  const ruta = `${raiz}/:id/documentos`;
  const rutaDocumento = `${ruta}/:documento`;
  const { origen, documentos } = clase;
  rutas.addHook("onRequest", async (_request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    // También para cambiar el título o eliminar: sin la carpeta quedarían ficheros sin documento.
    if (!(await estaMontada(carpeta))) return reply.code(503).send({ error: SIN_ALMACEN });
  });
  aceptarFormularios(rutas, carpeta);

  for (const url of [ruta, `${raiz}/:id/tareas/:tarea/documentos`]) {
    rutas.post(url, async ({ identidad, params, body, log, headers }, reply) => {
      if (!identidad || !db) throw new Error("Falta la identidad o la base de datos");
      const ids = z.object({ id: idSchema, tarea: idSchema.optional() }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const { id, tarea } = ids.data;
      const formulario = body instanceof FormData ? body : new FormData();
      const titulo = textoDe(formulario, "titulo").trim();
      const elegido = ficheroDe(formulario, "fichero");
      const persona = firmante(identidad);
      const { estado, cuerpo } = await conFichero(
        carpeta,
        db,
        log,
        elegido,
        documentos,
        (guardar) =>
          escribir(db, clase, id, persona, async (trx, nc) => {
            const que = tarea === undefined ? "documentos" : "acciones";
            const motivo = tarea === undefined ? undefined : clase.sinAcciones(nc);
            const rechazada = impedida(clase, nc, que, motivo, confirmadoEn(headers));
            if (rechazada) return rechazada;
            if (tarea !== undefined) {
              const { rows } = await sql`SELECT 1 FROM ${tabla(origen.tareas)} t
                JOIN ${tabla(origen.acciones)} a USING (idaccioncorrectiva)
                WHERE t.idaccionrealizada = ${tarea}
                  AND ${sql.ref(`a.${origen.clave}`)} = ${id}`.execute(trx);
              if (rows.length === 0) return rechazo(404, NO_EXISTE);
            }
            const dueno: Dueno =
              tarea === undefined ? { de: "idnc", id } : { de: "idar", id: tarea };
            const campos = await comprobarDocumento(trx, titulosDeNc(origen, id), titulo, elegido);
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

  rutas.put(rutaDocumento, async ({ identidad, params, body, headers }, reply) => {
    if (!identidad || !db) throw new Error("Falta la identidad o la base de datos");
    const ids = idsDocumento.safeParse(params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const { data } = edicionDocumentoSchema.safeParse(body);
    const { estado, cuerpo } = data
      ? await escribir(
          db,
          clase,
          ids.data.id,
          firmante(identidad),
          cambiarTitulo(clase, ids.data, data.base, data.titulo.trim(), confirmadoEn(headers)),
        )
      : SIN_LA_BASE;
    return reply.code(estado).send(cuerpo);
  });

  rutas.delete(rutaDocumento, async ({ identidad, params, body, log, headers }, reply) => {
    if (!identidad || !db || !carpeta) throw new Error("Falta la identidad, la base o la carpeta");
    const ids = idsDocumento.safeParse(params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const { data } = baseDocumentoSchema.safeParse(body);
    if (!data) return reply.code(SIN_LA_BASE.estado).send(SIN_LA_BASE.cuerpo);
    let nombre = "";
    let carpetas: string[] = [];
    const si = confirmadoEn(headers);
    const eliminar = sobreDocumento(clase, ids.data, data.base, si, async (trx, d, dueno, nc) => {
      if (d.unicaEvidencia && clase.exigeEvidencia) return rechazo(409, ULTIMA_EVIDENCIA);
      const falta = d.unicaEvidencia && sinConfirmar("evidencia", SIN_EVIDENCIA, si);
      if (falta) return falta;
      nombre = d.nombreanexo ?? "";
      // Antes de eliminar la fila, que es la que dice dónde está.
      if (nombre !== "") carpetas = await documentos.ubicar(trx, d.id);
      await sql`DELETE FROM ${tabla(documentos.tabla)} WHERE iddocumento = ${d.id}`.execute(trx);
      // DO:53-59, aquí con la NC o la tarea de la que era (D-41).
      const deQuien =
        dueno.de === "idnc" ? `de NC:${clase.nombre(nc)}` : `AR:${d.textoTarea ?? ""}`;
      const titulo = `Eliminación de Documento; ${d.titulo} ${deQuien}`;
      const linea = d.unicaEvidencia ? "Era la única evidencia de la tarea, ya terminada." : null;
      return { estado: 200, cuerpo: {}, entrada: { ...dueno, titulo, linea } };
    });
    const persona = firmante(identidad);
    const { estado, cuerpo } = await escribir(db, clase, ids.data.id, persona, eliminar);
    if (estado !== 200) return reply.code(estado).send(cuerpo);

    // Ya confirmado: pase lo que pase con el fichero, el documento no vuelve.
    try {
      // Que ya no esté, o que nunca tuviera, no es un error (DO:50).
      if (nombre !== "") {
        // El Access no espera a la web: se mira ya confirmado, por si acaba de guardar otro con ese nombre. Queda un
        // instante entre mirar y borrar que no se puede cerrar desde aquí.
        if (await documentos.estaCompartido(db, nombre, carpetas)) {
          return { ficheroEliminado: false, aviso: COMPARTIDO } satisfies DocumentoEliminado;
        }
        await borrarFichero(carpeta, nombre, carpetas);
      }
    } catch (error) {
      const { documento } = ids.data;
      log.error({ err: error, documento }, "Deleted document file could not be removed");
      const respuesta: DocumentoEliminado = {
        ficheroEliminado: false,
        aviso: FICHERO_NO_ELIMINADO,
      };
      return respuesta;
    }
    return { ficheroEliminado: true, aviso: null } satisfies DocumentoEliminado;
  });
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
    });
    rutasDocumentos(rutas, db, "/api/nc-proyecto", NC_PROYECTO, carpeta);
  });
}
