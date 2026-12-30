import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type Selectable, sql } from "kysely";
import { z } from "zod";
import {
  type AnexoEliminadoResponse,
  type AnexoMutadoResponse,
  renombrarAnexoBodySchema,
} from "../shared/anexos-publicacion.js";
import type { AmbitoAnexoItem, AnexoItem } from "../shared/biblioteca.js";
import { SUPLANTACION } from "../shared/me.js";
import {
  type CarpetaAnexos,
  claveAnexoSegura,
  ficheroDeFormulario,
  SIN_ALMACEN_ANEXOS,
  textoDeFormulario,
} from "./almacen-anexos.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";
import { esSi, fechaIso } from "./publicabilidad.js";
import {
  construirNombreArchivoAnexo,
  esTituloAnexoDuplicado,
  validarAmbitoAltaAnexo,
  validarNombreArchivoSubida,
} from "./publicacion-logica.js";
import {
  cargarContextoAutorizado,
  ERROR_EDICION_NO_ACTIVA,
  parsearFechaLocal,
  primerErrorZod,
  registrarActualizacionEdicionTrx,
  resolverUsuarioRed,
} from "./riesgos-escritura.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const ERROR_SUPLANTACION_ANEXOS =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar ni subir anexos.";
const ERROR_ANEXO_NO_ENCONTRADO = "No se ha encontrado el anexo solicitado en esta gestión.";
const ERROR_FICHERO_NO_ENCONTRADO =
  "El fichero de este anexo no está disponible en el almacenamiento.";
const ERROR_NO_LEIDO = "No se ha podido leer el fichero del anexo.";
const ERROR_NO_GUARDADO = "No se ha podido guardar el fichero del anexo. No se ha cambiado nada.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const paramsAnexoSchema = z.object({
  id: z.coerce.number().int().positive(),
  idAnexo: z.coerce.number().int().positive(),
});

function obtenerIdentidadEscrituraAnexos(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_ANEXOS, codigo: SUPLANTACION });
    return null;
  }
  return request.identidad;
}

function clasificarAmbitoRow(a: {
  idaccionmitigacion: number | null;
  idaccioncontingencia: number | null;
  idriesgo: number | null;
  idedicion: number | null;
}): AmbitoAnexoItem {
  if (a.idaccionmitigacion != null || a.idaccioncontingencia != null) return "accion";
  if (a.idriesgo != null) return "riesgo";
  if (a.idedicion != null) return "edicion";
  return "proyecto";
}

export function mapearFilaAnexo(
  a: Selectable<Database["gestion_riesgos_legacy.tbanexos"]>,
  edicionNum: number | null,
  codigoRiesgo: string | null,
): AnexoItem {
  return {
    idAnexo: a.idanexo,
    idProyecto: a.idproyecto,
    idEdicion: a.idedicion,
    edicion: edicionNum,
    idRiesgo: a.idriesgo,
    codigoRiesgo,
    idAccionMitigacion: a.idaccionmitigacion,
    idAccionContingencia: a.idaccioncontingencia,
    ambito: clasificarAmbitoRow(a),
    fechaAnexo: fechaIso(a.fechaanexo),
    titulo: a.titulo?.trim() || a.nombrearchivo?.trim() || `Anexo #${a.idanexo}`,
    nombreArchivo: a.nombrearchivo,
    evidenciaUte: esSi(a.evidenciaute),
    evidenciaSuministrador: esSi(a.evidenciasuministrador),
  };
}

function parsearEnteroOpcional(texto: string): number | null {
  if (!texto) return null;
  const n = Number(texto);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function guardarFicheroSeguro(
  carpeta: CarpetaAnexos,
  nombreArchivo: string,
  fichero: File,
): Promise<void> {
  const clave = claveAnexoSegura(nombreArchivo);
  const flujo = Readable.fromWeb(fichero.stream() as ReadableStream);
  await carpeta.almacen.guardar(clave, flujo, { maxBytes: carpeta.maxBytes });
}

export async function borrarFicheroSiNoCompartido(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos | undefined,
  log: FastifyBaseLogger,
  nombreArchivo: string | null | undefined,
): Promise<void> {
  const limpio = nombreArchivo?.trim();
  if (!carpeta || !limpio) return;
  try {
    const { rows } = await sql<{ compartido: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM gestion_riesgos_legacy.tbanexos
        WHERE lower(trim(coalesce(nombrearchivo, ''))) = lower(${limpio})
      ) AS compartido
    `.execute(db);
    if (rows[0]?.compartido === true) return;
    await carpeta.almacen.borrar(claveAnexoSegura(limpio));
  } catch (error) {
    log.error({ err: error }, "Annex file could not be deleted from storage");
  }
}

export function mapearErrorAlmacen(
  error: unknown,
  log: FastifyBaseLogger,
  fallbackTexto: string,
): { estado: 413 | 502 | 503; error: string } {
  if (!(error instanceof ErrorAlmacenAnexos)) throw error;
  if (error.causa === "demasiado-grande") {
    return { estado: 413, error: "El fichero supera el tamaño máximo permitido." };
  }
  if (error.causa === "raiz-inexistente") {
    log.error({ err: error, causa: error.causa }, "Annex storage root is unavailable");
    return { estado: 503, error: SIN_ALMACEN_ANEXOS };
  }
  log.error({ err: error, causa: error.causa }, "Annex storage write failed");
  return { estado: 502, error: fallbackTexto };
}

/** Loads all existing filenames for a project to avoid monotonic suffix collisions. */
export async function listarNombresArchivoProyecto(
  db: Kysely<Database>,
  idProyecto: number,
  idsEdiciones: readonly number[],
): Promise<string[]> {
  const filas = await db
    .selectFrom("gestion_riesgos_legacy.tbanexos")
    .select("nombrearchivo")
    .where((eb) => {
      const conds = [eb("idproyecto", "=", idProyecto)];
      if (idsEdiciones.length > 0) conds.push(eb("idedicion", "in", idsEdiciones));
      return eb.or(conds);
    })
    .execute();
  return filas.map((f) => f.nombrearchivo?.trim() ?? "").filter((n) => n.length > 0);
}

/** Loads visible scope titles for case-insensitive uniqueness checks (`#264`/`#332`). */
async function cargarTitulosEnAmbitoVisible(
  db: Kysely<Database>,
  params: {
    idEdicion: number;
    idRiesgo: number | null;
    idAccionMitigacion: number | null;
    idAccionContingencia: number | null;
  },
): Promise<{ idAnexo: number; titulo: string | null }[]> {
  let consulta = db
    .selectFrom("gestion_riesgos_legacy.tbanexos")
    .select(["idanexo as idAnexo", "titulo"]);

  if (params.idAccionMitigacion != null) {
    consulta = consulta.where("idaccionmitigacion", "=", params.idAccionMitigacion);
  } else if (params.idAccionContingencia != null) {
    consulta = consulta.where("idaccioncontingencia", "=", params.idAccionContingencia);
  } else if (params.idRiesgo != null) {
    consulta = consulta
      .where("idriesgo", "=", params.idRiesgo)
      .where("idaccionmitigacion", "is", null)
      .where("idaccioncontingencia", "is", null);
  } else {
    consulta = consulta
      .where("idedicion", "=", params.idEdicion)
      .where("idriesgo", "is", null)
      .where("idaccionmitigacion", "is", null)
      .where("idaccioncontingencia", "is", null);
  }

  return consulta.execute();
}

function extraerAmbitoPreliminar(body: unknown): string | null {
  if (body instanceof FormData) {
    return textoDeFormulario(body, "ambito") || null;
  }
  if (body && typeof body === "object" && "ambito" in body) {
    const val = (body as { ambito?: unknown }).ambito;
    return typeof val === "string" ? val.trim() : null;
  }
  return null;
}

async function subirAnexoDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  form: FormData,
): Promise<
  | { estado: 201; datos: AnexoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409 | 413 | 502 | 503; error: string }
> {
  const ambitoRaw = textoDeFormulario(form, "ambito") || "edicion";
  const ambitoVal = validarAmbitoAltaAnexo(ambitoRaw);
  if (!ambitoVal.ok || !ambitoVal.ambito) {
    return { estado: 400, error: ambitoVal.error ?? "El ámbito del anexo no es válido." };
  }

  const titulo = textoDeFormulario(form, "titulo");
  if (!titulo) {
    return { estado: 400, error: "El título del anexo es obligatorio." };
  }
  if (titulo.length > 255) {
    return { estado: 400, error: "El título del anexo no puede superar los 255 caracteres." };
  }

  const fichero = ficheroDeFormulario(form, "fichero");
  if (!fichero) {
    return { estado: 400, error: "Debe adjuntar un fichero para dar de alta el anexo." };
  }
  if (fichero.size > carpeta.maxBytes) {
    return {
      estado: 413,
      error: `El fichero supera el tamaño máximo permitido (${Math.round(carpeta.maxBytes / 1024 / 1024)} MB).`,
    };
  }
  const archivoVal = validarNombreArchivoSubida(fichero.name);
  if (!archivoVal.ok) {
    return { estado: 400, error: archivoVal.error ?? "El nombre del fichero no es válido." };
  }

  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  let idRiesgo: number | null = null;
  let codigoRiesgo: string | null = null;
  let codigoUnico: string | null = null;
  let idAccionMitigacion: number | null = null;
  let idAccionContingencia: number | null = null;

  if (ambitoVal.ambito === "riesgo" || ambitoVal.ambito === "accion") {
    const idRiesgoReq = parsearEnteroOpcional(textoDeFormulario(form, "idRiesgo"));
    if (!idRiesgoReq) {
      return { estado: 400, error: "Debe seleccionar un riesgo de la edición activa." };
    }
    const riesgo = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "idedicion", "codigoriesgo", "codigounico"])
      .where("idriesgo", "=", idRiesgoReq)
      .executeTakeFirst();
    if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
      return { estado: 404, error: "No se ha encontrado el riesgo indicado en esta gestión." };
    }
    if (riesgo.idedicion !== ultimaEdicion.idedicion) {
      return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
    }
    idRiesgo = riesgo.idriesgo;
    codigoRiesgo = riesgo.codigoriesgo;
    codigoUnico = riesgo.codigounico;

    if (ambitoVal.ambito === "accion") {
      const idAccPm = parsearEnteroOpcional(textoDeFormulario(form, "idAccionMitigacion"));
      const idAccPc = parsearEnteroOpcional(textoDeFormulario(form, "idAccionContingencia"));
      if ((idAccPm == null && idAccPc == null) || (idAccPm != null && idAccPc != null)) {
        return {
          estado: 400,
          error:
            "Debe seleccionar exactamente una acción de mitigación o de contingencia para el anexo.",
        };
      }
      if (idAccPm != null) {
        const acc = await db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle as d")
          .innerJoin(
            "gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p",
            "p.idmitigacion",
            "d.idmitigacion",
          )
          .select(["d.idaccionmitigacion", "p.idriesgo"])
          .where("d.idaccionmitigacion", "=", idAccPm)
          .executeTakeFirst();
        if (!acc || acc.idriesgo !== idRiesgo) {
          return {
            estado: 404,
            error: "La acción de mitigación indicada no pertenece al riesgo seleccionado.",
          };
        }
        idAccionMitigacion = acc.idaccionmitigacion;
      } else if (idAccPc != null) {
        const acc = await db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle as d")
          .innerJoin(
            "gestion_riesgos_legacy.tbriesgosplancontingenciappal as p",
            "p.idcontingencia",
            "d.idcontingencia",
          )
          .select(["d.idaccioncontingencia", "p.idriesgo"])
          .where("d.idaccioncontingencia", "=", idAccPc)
          .executeTakeFirst();
        if (!acc || acc.idriesgo !== idRiesgo) {
          return {
            estado: 404,
            error: "La acción de contingencia indicada no pertenece al riesgo seleccionado.",
          };
        }
        idAccionContingencia = acc.idaccioncontingencia;
      }
    }
  }

  const [existentesScope, nombresExistentes, usuarioRed] = await Promise.all([
    cargarTitulosEnAmbitoVisible(db, {
      idEdicion: ultimaEdicion.idedicion,
      idRiesgo,
      idAccionMitigacion,
      idAccionContingencia,
    }),
    listarNombresArchivoProyecto(
      db,
      idProyecto,
      ediciones.map((e) => e.idedicion),
    ),
    resolverUsuarioRed(db, identidad),
  ]);

  if (esTituloAnexoDuplicado(titulo, existentesScope)) {
    return {
      estado: 409,
      error: "Ya existe otro anexo con el mismo título en este ámbito.",
    };
  }

  const nombreArchivo = construirNombreArchivoAnexo({
    ambito: ambitoVal.ambito,
    idProyecto,
    edicion: ultimaEdicion.edicion,
    codigoUnico,
    extension: archivoVal.extension,
    nombresExistentes,
  });

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  let ficheroEscrito = false;

  try {
    await guardarFicheroSeguro(carpeta, nombreArchivo, fichero);
    ficheroEscrito = true;

    const insertado = await db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbanexos")
        .values({
          idproyecto: idProyecto,
          idedicion: ultimaEdicion.idedicion,
          idriesgo: idRiesgo,
          fechaanexo: parsearFechaLocal(hoyIso),
          titulo,
          nombrearchivo: nombreArchivo,
          evidenciaute: "No",
          evidenciasuministrador: "No",
          idaccionmitigacion: idAccionMitigacion,
          idaccioncontingencia: idAccionContingencia,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await registrarActualizacionEdicionTrx(trx, {
        proyecto,
        ediciones,
        edicionActiva: ultimaEdicion,
        usuarioRed,
        ahora,
        hoyIso,
      });

      return row;
    });

    return {
      estado: 201,
      datos: {
        anexo: mapearFilaAnexo(insertado, ultimaEdicion.edicion, codigoRiesgo),
      },
    };
  } catch (error) {
    if (ficheroEscrito) {
      await carpeta.almacen.borrar(claveAnexoSegura(nombreArchivo)).catch(() => undefined);
    }
    if (error instanceof ErrorAlmacenAnexos) {
      return mapearErrorAlmacen(error, log, ERROR_NO_GUARDADO);
    }
    throw error;
  }
}

async function renombrarAnexoDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idAnexo: number,
  titulo: string,
): Promise<
  { estado: 200; datos: AnexoMutadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const idsEdiciones = new Set(ediciones.map((e) => e.idedicion));
  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbanexos")
    .selectAll()
    .where("idanexo", "=", idAnexo)
    .executeTakeFirst();

  if (
    !existente ||
    (existente.idproyecto !== idProyecto &&
      (existente.idedicion == null || !idsEdiciones.has(existente.idedicion)))
  ) {
    return { estado: 404, error: ERROR_ANEXO_NO_ENCONTRADO };
  }

  if (existente.idedicion != null && existente.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [existentesScope, riesgoRow, usuarioRed] = await Promise.all([
    cargarTitulosEnAmbitoVisible(db, {
      idEdicion: existente.idedicion ?? ultimaEdicion.idedicion,
      idRiesgo: existente.idriesgo,
      idAccionMitigacion: existente.idaccionmitigacion,
      idAccionContingencia: existente.idaccioncontingencia,
    }),
    existente.idriesgo != null
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select("codigoriesgo")
          .where("idriesgo", "=", existente.idriesgo)
          .executeTakeFirst()
      : Promise.resolve(undefined),
    resolverUsuarioRed(db, identidad),
  ]);

  if (esTituloAnexoDuplicado(titulo, existentesScope, idAnexo)) {
    return { estado: 409, error: "Ya existe otro anexo con el mismo título en este ámbito." };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const actualizado = await db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable("gestion_riesgos_legacy.tbanexos")
      .set({ titulo })
      .where("idanexo", "=", idAnexo)
      .returningAll()
      .executeTakeFirstOrThrow();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return row;
  });

  const edicionNum =
    actualizado.idedicion != null
      ? (ediciones.find((e) => e.idedicion === actualizado.idedicion)?.edicion ?? null)
      : null;

  return {
    estado: 200,
    datos: {
      anexo: mapearFilaAnexo(actualizado, edicionNum, riesgoRow?.codigoriesgo ?? null),
    },
  };
}

async function eliminarAnexoDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos | undefined,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  idAnexo: number,
): Promise<
  { estado: 200; datos: AnexoEliminadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const idsEdiciones = new Set(ediciones.map((e) => e.idedicion));
  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbanexos")
    .selectAll()
    .where("idanexo", "=", idAnexo)
    .executeTakeFirst();

  if (
    !existente ||
    (existente.idproyecto !== idProyecto &&
      (existente.idedicion == null || !idsEdiciones.has(existente.idedicion)))
  ) {
    return { estado: 404, error: ERROR_ANEXO_NO_ENCONTRADO };
  }

  if (existente.idedicion != null && existente.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
      .set({ idanexo: null })
      .where("idanexo", "=", idAnexo)
      .execute();

    await trx
      .deleteFrom("gestion_riesgos_legacy.tbanexos")
      .where("idanexo", "=", idAnexo)
      .execute();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });
  });

  await borrarFicheroSiNoCompartido(db, carpeta, log, existente.nombrearchivo);

  return {
    estado: 200,
    datos: { eliminado: true, idAnexo },
  };
}

export function registrarRutasAnexosEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
  carpeta?: CarpetaAnexos,
): void {
  app.post("/api/gestiones/:id/anexos", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraAnexos(request, reply);
    if (!identidad) return;

    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }

    // Fail fast on Plan-level upload (`PermiteAltaAnexo = False`, `#264`/`#332`) BEFORE DB/storage.
    const ambitoPre = extraerAmbitoPreliminar(request.body);
    if (ambitoPre != null) {
      const checkAmbito = validarAmbitoAltaAnexo(ambitoPre);
      if (!checkAmbito.ok) {
        return reply.code(400).send({ error: checkAmbito.error });
      }
    }

    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!carpeta) return reply.code(503).send({ error: SIN_ALMACEN_ANEXOS });

    if (!(request.body instanceof FormData)) {
      return reply
        .code(400)
        .send({ error: "Debe enviar el anexo como formulario multipart/form-data." });
    }

    const res = await subirAnexoDb(
      db,
      carpeta,
      request.log,
      identidad,
      params.data.id,
      request.body,
    );
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.get("/api/gestiones/:id/anexos/:idAnexo/descargar", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsAnexoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de anexo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!carpeta) return reply.code(503).send({ error: SIN_ALMACEN_ANEXOS });

    const ctx = await cargarContextoAutorizado(db, request.identidad, params.data.id);
    if (ctx.estado !== 200) return reply.code(ctx.estado).send({ error: ctx.error });

    const idsEdiciones = new Set(ctx.ediciones.map((e) => e.idedicion));
    const anexo = await db
      .selectFrom("gestion_riesgos_legacy.tbanexos")
      .select(["idanexo", "idproyecto", "idedicion", "nombrearchivo"])
      .where("idanexo", "=", params.data.idAnexo)
      .executeTakeFirst();

    if (
      !anexo ||
      (anexo.idproyecto !== params.data.id &&
        (anexo.idedicion == null || !idsEdiciones.has(anexo.idedicion)))
    ) {
      return reply.code(404).send({ error: ERROR_ANEXO_NO_ENCONTRADO });
    }

    const nombreArchivo = anexo.nombrearchivo?.trim();
    if (!nombreArchivo) {
      return reply.code(404).send({ error: ERROR_FICHERO_NO_ENCONTRADO });
    }

    try {
      const clave = claveAnexoSegura(nombreArchivo);
      const leido = await carpeta.almacen.leer(clave);
      return reply
        .header("Content-Type", "application/octet-stream")
        .header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(clave)}`)
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Length", leido.bytes)
        .send(leido.flujo);
    } catch (error) {
      if (!(error instanceof ErrorAlmacenAnexos)) throw error;
      if (error.causa === "no-existe" || error.causa === "clave-invalida") {
        return reply.code(404).send({ error: ERROR_FICHERO_NO_ENCONTRADO });
      }
      request.log.error({ err: error, anexo: params.data.idAnexo }, "Annex file could not be read");
      return error.causa === "raiz-inexistente"
        ? reply.code(503).send({ error: SIN_ALMACEN_ANEXOS })
        : reply.code(502).send({ error: ERROR_NO_LEIDO });
    }
  });

  app.patch("/api/gestiones/:id/anexos/:idAnexo", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraAnexos(request, reply);
    if (!identidad) return;

    const params = paramsAnexoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de anexo no es válido." });
    }
    const body = renombrarAnexoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await renombrarAnexoDb(
      db,
      identidad,
      params.data.id,
      params.data.idAnexo,
      body.data.titulo,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/gestiones/:id/anexos/:idAnexo", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraAnexos(request, reply);
    if (!identidad) return;

    const params = paramsAnexoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de anexo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await eliminarAnexoDb(
      db,
      carpeta,
      request.log,
      identidad,
      params.data.id,
      params.data.idAnexo,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
