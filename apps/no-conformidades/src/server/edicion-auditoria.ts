import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  baseDocumentoSchema,
  type DocumentoCambiado,
  type DocumentoEliminado,
  edicionDocumentoSchema,
  MENSAJES_DOCUMENTO,
} from "../shared/documentos-proyecto.js";
import {
  type AuditoriaCambiada,
  type AuditoriaEliminada,
  type AuditoriaGuardada,
  auditoriaSchema,
  baseAuditoriaSchema,
  type CampoAuditoria,
  type DatosAuditoria,
  edicionAuditoriaSchema,
  type ValoresAuditoria,
} from "../shared/edicion-auditoria.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { noValida } from "./acciones-proyecto.js";
import type { Database } from "./db.js";
import { DE_AUDITORIA, SIN_ALMACEN } from "./documentos.js";
import {
  COMPARTIDO,
  comparable,
  FICHERO_NO_ELIMINADO,
  SIN_LA_BASE,
} from "./documentos-proyecto.js";
import { cambiada, type Respuesta, rechazo, SIN_BASE, SIN_CAMBIOS } from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { DOCUMENTO, ID_NO_VALIDO, NO_EXISTE, NOMBRE, texto } from "./ficha-comun.js";
import {
  aceptarFormularios,
  almacenando,
  borrarFichero,
  type Carpeta,
  comprobarDocumento,
  type Documento,
  estaMontada,
  ficheroDe,
  partesDe,
  textoDe,
} from "./fichero-proyecto.js";
import { esDeCalidad } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * Crear, cambiar y eliminar una auditoría, y añadir, cambiar de título y eliminar sus documentos propios. Las citas
 * `fichero:línea` son del código del Access; «AO» es AuditoriaOperaciones.cls y «DA», DocumentoAuditoria.cls. No se anota
 * nada: el histórico de auditorías solo tiene columnas para NC, acciones y tareas, y el Access tampoco lo hace (D-53).
 */

const RUTA = "/api/auditorias";
const RUTA_AUDITORIA = "/api/auditorias/:id";
const RUTA_DOCUMENTOS = "/api/auditorias/:id/documentos";
const RUTA_DOCUMENTO = "/api/auditorias/:id/documentos/:documento";

const CAMPOS: CampoAuditoria[] = auditoriaSchema.keyof().options;
const SOLO_CALIDAD = "Solo Calidad y los administradores cambian auditorías.";
const ESTA = "esta auditoría";
const CON_DOCUMENTOS =
  "Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo.";
const CON_NC = "Tiene al menos una no conformidad asociada. No se puede eliminar.";
const ELIMINADA = "La auditoría se ha eliminado.";
const FICHEROS_NO_ELIMINADOS =
  "La auditoría se ha eliminado, pero no se han podido borrar todos sus ficheros de la carpeta de anexos.";
const COMPARTIDOS = "Se conservan los ficheros que usa otro documento.";

/** Lo que se guarda, o todo lo que falta o no vale (AO:18-51). */
function comprobar(peticion: unknown): { datos: DatosAuditoria } | { rechazo: Respuesta } {
  const { data, error } = auditoriaSchema.safeParse(peticion);
  if (data) return { datos: data };
  return {
    rechazo: noValida(Object.fromEntries(error.issues.map((i) => [String(i.path[0]), i.message]))),
  };
}

const crear = (db: Kysely<Database>, { tipo, fechaInicio, fechaFin }: DatosAuditoria) =>
  enTransaccion(db, [], async (trx): Promise<Respuesta> => {
    const { rows } = await sql<AuditoriaGuardada>`
      INSERT INTO noconformidades_legacy.tbauditorias AS au (tipo, fechainicio, fechafin)
      VALUES (${tipo}, ${fechaInicio}, ${fechaFin})
      RETURNING au.idauditoria AS id, ${NOMBRE} AS nombre`.execute(trx);
    if (!rows[0]) throw new Error("No se ha creado la auditoría");
    return { estado: 201, cuerpo: rows[0] };
  });

/** `nombre` es también el de su carpeta. */
type Auditoria = { nombre: string; valores: ValoresAuditoria };

/** Todo o nada, con la auditoría bloqueada: mientras tanto, nadie le añade una no conformidad ni un documento propio. */
const conAuditoria = (
  db: Kysely<Database>,
  id: number,
  cambio: (trx: Transaction<Database>, auditoria: Auditoria) => Promise<Respuesta>,
): Promise<Respuesta> =>
  enTransaccion(db, [], async (trx) => {
    const { rows } = await sql<Auditoria>`
      SELECT ${NOMBRE} AS nombre, json_build_object(
        'tipo', ${texto(sql`au.tipo`)},
        'fechaInicio', ${texto(dia(sql`au.fechainicio`))},
        'fechaFin', ${texto(dia(sql`au.fechafin`))}) AS valores
      FROM noconformidades_legacy.tbauditorias au
      WHERE au.idauditoria = ${id} FOR UPDATE OF au`.execute(trx);
    return rows[0] ? cambio(trx, rows[0]) : rechazo(404, NO_EXISTE);
  });

/** Un cambio sobre una auditoría que sigue como se miraba. */
const sobreAuditoria = (
  db: Kysely<Database>,
  id: number,
  base: ValoresAuditoria,
  cambio: (trx: Transaction<Database>, auditoria: Auditoria) => Promise<Respuesta>,
) =>
  conAuditoria(db, id, async (trx, auditoria) => {
    const { valores } = auditoria;
    if (CAMPOS.some((campo) => base[campo] !== valores[campo])) {
      const cuerpo: AuditoriaCambiada = cambiada({ valores }, ESTA);
      return { estado: 409, cuerpo };
    }
    return cambio(trx, auditoria);
  });

const cambiar = (
  db: Kysely<Database>,
  id: number,
  base: ValoresAuditoria,
  peticion: Record<string, unknown>,
) =>
  sobreAuditoria(db, id, base, async (trx, { nombre }) => {
    if (CAMPOS.every((campo) => (peticion[campo] ?? "") === base[campo])) {
      return rechazo(409, SIN_CAMBIOS);
    }
    const comprobada = comprobar(peticion);
    if ("rechazo" in comprobada) return comprobada.rechazo;
    const { tipo, fechaInicio, fechaFin } = comprobada.datos;
    const { rows } = await sql<{ nombre: string; conDocumentos: boolean }>`
      SELECT ${NOMBRE} AS nombre,
        EXISTS (SELECT 1 ${DE_AUDITORIA} WHERE au.idauditoria = ${id}) AS "conDocumentos"
      FROM (VALUES (${fechaInicio}::date, ${tipo}::text)) AS au (fechainicio, tipo)`.execute(trx);
    // El nombre es el de la carpeta de sus documentos, de los de sus NC y de los de sus tareas: dejarían de encontrarse
    // (D-49). El Access no lo impide.
    const nuevo = rows[0]?.nombre ?? "";
    if (nuevo !== nombre && rows[0]?.conDocumentos) return rechazo(409, CON_DOCUMENTOS);
    // AO:92-98.
    await sql`UPDATE noconformidades_legacy.tbauditorias
      SET tipo = ${tipo}, fechainicio = ${fechaInicio}, fechafin = ${fechaFin}
      WHERE idauditoria = ${id}`.execute(trx);
    return { estado: 200, cuerpo: { id, nombre: nuevo } satisfies AuditoriaGuardada };
  });

/**
 * De los ficheros de las filas que se acaban de eliminar, los que todavía usa otro documento: uno de una auditoría con la
 * misma carpeta, uno que lleve una ruta, que podría llegar a ella, o uno de proyecto, como al eliminar uno de estos.
 * Equivocarse así deja un fichero de más; al revés, borraría el de otro.
 */
async function leerCompartidos(
  db: Kysely<Database>,
  carpeta: string,
  nombres: string[],
): Promise<string[]> {
  const { rows } = await sql<{ nombre: string }>`
    SELECT v.nombre FROM unnest(${nombres}::text[]) AS v (nombre)
    WHERE EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbncdocumentos d
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
    ) OR EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbdocumentosauditorias d
      LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = d.idauditoria
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
        AND (${comparable(NOMBRE)} = ${comparable(sql`${carpeta}::text`)}
          OR d.nombreanexo ~ '[\\\\/]')
    )`.execute(db);
  return rows.map((r) => r.nombre);
}

/**
 * Con sus filas ya eliminadas y confirmadas, uno a uno, mirando justo antes si otro documento lo usa: el Access no espera a
 * la web. Queda un instante entre mirar y borrar que no se puede cerrar desde aquí. Devuelve cuántos se quedan porque los
 * usa otro y cuántos no se han podido borrar; si ya no está, no cuenta.
 */
async function borrarFicheros(
  db: Kysely<Database>,
  carpeta: Carpeta | undefined,
  log: FastifyBaseLogger,
  id: number,
  { nombre, ficheros }: { nombre: string; ficheros: string[] },
): Promise<{ compartidos: number; fallidos: number }> {
  let compartidos = 0;
  let fallidos = 0;
  for (const fichero of ficheros) {
    try {
      if (!carpeta) throw new Error(SIN_ALMACEN);
      if ((await leerCompartidos(db, nombre, [fichero])).length > 0) compartidos++;
      else await borrarFichero(carpeta, fichero, nombre);
    } catch (error) {
      fallidos++;
      log.error({ err: error, auditoria: id }, "Deleted document file could not be removed");
    }
  }
  return { compartidos, fallidos };
}

async function eliminar(
  db: Kysely<Database>,
  id: number,
  base: ValoresAuditoria,
  carpeta: Carpeta | undefined,
  log: FastifyBaseLogger,
): Promise<Respuesta> {
  const montada = await estaMontada(carpeta);
  let borrar = { nombre: "", ficheros: [] as string[] };
  const respuesta = await sobreAuditoria(db, id, base, async (trx, { nombre }) => {
    // AO:130-133: también las borradas (constructor.bas:6121). La clave ajena se las llevaría.
    const ncs = await sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidadesauditoria
      WHERE idauditoria = ${id} LIMIT 1`.execute(trx);
    if (ncs.rows.length > 0) return rechazo(409, CON_NC);
    const { rows } = await sql<{ nombreanexo: string }>`SELECT DISTINCT nombreanexo
      FROM noconformidades_legacy.tbdocumentosauditorias
      WHERE idauditoria = ${id} AND nombreanexo <> ''`.execute(trx);
    // Sin la carpeta quedarían ficheros sin documento.
    if (rows.length > 0 && !montada) return rechazo(503, SIN_ALMACEN);
    // AO:151-166.
    await sql`DELETE FROM noconformidades_legacy.tbdocumentosauditorias
      WHERE idauditoria = ${id}`.execute(trx);
    borrar = { nombre, ficheros: rows.map((r) => r.nombreanexo) };
    await sql`DELETE FROM noconformidades_legacy.tbauditorias
      WHERE idauditoria = ${id}`.execute(trx);
    return { estado: 200, cuerpo: {} };
  });
  if (respuesta.estado !== 200) return respuesta;

  const { compartidos, fallidos } = await borrarFicheros(db, carpeta, log, id, borrar);
  const ficherosNoEliminados = fallidos + compartidos;
  const aviso = [
    fallidos > 0 ? FICHEROS_NO_ELIMINADOS : ELIMINADA,
    ...(compartidos > 0 ? [COMPARTIDOS] : []),
  ].join(" ");
  const cuerpo: AuditoriaEliminada = {
    ficherosNoEliminados,
    aviso: ficherosNoEliminados > 0 ? aviso : null,
  };
  return { estado: 200, cuerpo };
}

/** La fila, que solo lleva la auditoría y el título, como en el Access, y su fichero (DocumentoAuditoriaOperaciones.cls:62-84). */
const anadirDocumento = (
  db: Kysely<Database>,
  id: number,
  titulo: string,
  elegido: File | undefined,
  carpeta: Carpeta | undefined,
  log: FastifyBaseLogger,
) =>
  almacenando(carpeta, db, log, elegido, "tbdocumentosauditorias", (almacenar) =>
    conAuditoria(db, id, async (trx, { nombre }) => {
      const campos = await comprobarDocumento(trx, { de: "auditoria", id }, titulo, elegido);
      if (!elegido) campos.fichero = MENSAJES_DOCUMENTO.sinFichero;
      if (!elegido || Object.keys(campos).length > 0) return noValida(campos);
      const { rows } = await sql<{ id: number }>`
        INSERT INTO noconformidades_legacy.tbdocumentosauditorias (idauditoria, documento)
        VALUES (${id}, ${titulo}) RETURNING iddocumento AS id`.execute(trx);
      if (!rows[0]) throw new Error("No se ha creado el documento");
      const documento = rows[0].id;
      // DA:435, con el identificador en vez del ordinal: no se repite, tampoco en una carpeta que comparten dos
      // auditorías (D-48).
      const archivo = `AU_w${documento}.${partesDe(elegido.name).extension}`;
      await sql`UPDATE noconformidades_legacy.tbdocumentosauditorias SET nombreanexo = ${archivo}
        WHERE iddocumento = ${documento}`.execute(trx);
      await almacenar(documento, archivo, elegido, nombre);
      return { estado: 201, cuerpo: { id: documento, titulo, archivo } satisfies Documento };
    }),
  );

type Guardado = Documento & { nombreanexo: string | null };

/** Un cambio sobre un documento propio de la auditoría que sigue con el título que se miraba. */
const sobreDocumento = (
  db: Kysely<Database>,
  { id, documento }: { id: number; documento: number },
  base: string,
  cambio: (
    trx: Transaction<Database>,
    documento: Guardado,
    auditoria: Auditoria,
  ) => Promise<Respuesta>,
) =>
  conAuditoria(db, id, async (trx, auditoria) => {
    const { rows } = await sql<Guardado>`SELECT ${DOCUMENTO}, d.nombreanexo
      FROM noconformidades_legacy.tbdocumentosauditorias d
      WHERE d.iddocumento = ${documento} AND d.idauditoria = ${id} FOR UPDATE OF d`.execute(trx);
    const guardado = rows[0];
    if (!guardado) return rechazo(404, NO_EXISTE);
    const { titulo } = guardado;
    if (titulo.trim() !== base.trim()) {
      const cuerpo: DocumentoCambiado = cambiada({ titulo }, ESTA);
      return { estado: 409, cuerpo };
    }
    return cambio(trx, guardado, auditoria);
  });

export function registrarEdicionAuditoria(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  carpeta: Carpeta | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
      if (!db) return reply.code(503).send({ error: SIN_BASE });
    });
    const base = () => {
      if (!db) throw new Error("Falta la base de datos: el hook debe ir antes");
      return db;
    };
    const idAuditoria = z.object({ id: idSchema });

    rutas.post(RUTA, async ({ body }, reply) => {
      const comprobada = comprobar(z.looseObject({}).catch({}).parse(body));
      const { estado, cuerpo } =
        "rechazo" in comprobada ? comprobada.rechazo : await crear(base(), comprobada.datos);
      return reply.code(estado).send(cuerpo);
    });

    rutas.put(RUTA_AUDITORIA, async ({ params, body }, reply) => {
      const ids = idAuditoria.safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const { data } = edicionAuditoriaSchema.safeParse(body);
      const { estado, cuerpo } = data
        ? await cambiar(base(), ids.data.id, data.base, data.valores)
        : SIN_LA_BASE;
      return reply.code(estado).send(cuerpo);
    });

    rutas.delete(RUTA_AUDITORIA, async ({ params, body, log }, reply) => {
      const ids = idAuditoria.safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const { data } = baseAuditoriaSchema.safeParse(body);
      const { estado, cuerpo } = data
        ? await eliminar(base(), ids.data.id, data.base, carpeta, log)
        : SIN_LA_BASE;
      return reply.code(estado).send(cuerpo);
    });

    rutas.register(async (deDocumentos) => {
      deDocumentos.addHook("onRequest", async (_request, reply) => {
        if (!(await estaMontada(carpeta))) return reply.code(503).send({ error: SIN_ALMACEN });
      });
      aceptarFormularios(deDocumentos, carpeta);
      const idsDocumento = idAuditoria.extend({ documento: idSchema });

      deDocumentos.post(RUTA_DOCUMENTOS, async ({ params, body, log }, reply) => {
        const ids = idAuditoria.safeParse(params);
        if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
        const formulario = body instanceof FormData ? body : new FormData();
        const titulo = textoDe(formulario, "titulo").trim();
        const elegido = ficheroDe(formulario, "fichero");
        const { estado, cuerpo } = await anadirDocumento(
          base(),
          ids.data.id,
          titulo,
          elegido,
          carpeta,
          log,
        );
        return reply.code(estado).send(cuerpo);
      });

      deDocumentos.put(RUTA_DOCUMENTO, async ({ params, body }, reply) => {
        const ids = idsDocumento.safeParse(params);
        if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
        const { data } = edicionDocumentoSchema.safeParse(body);
        if (!data) return reply.code(SIN_LA_BASE.estado).send(SIN_LA_BASE.cuerpo);
        const nuevo = data.titulo.trim();
        const { estado, cuerpo } = await sobreDocumento(
          base(),
          ids.data,
          data.base,
          async (trx, { id, titulo, archivo }) => {
            if (nuevo.toLowerCase() === titulo.trim().toLowerCase()) {
              return noValida({ titulo: MENSAJES_DOCUMENTO.igual });
            }
            const dueno = { de: "auditoria", id: ids.data.id } as const;
            const campos = await comprobarDocumento(trx, dueno, nuevo, undefined, id);
            if (campos.titulo) return noValida({ titulo: campos.titulo });
            await sql`UPDATE noconformidades_legacy.tbdocumentosauditorias
              SET documento = ${nuevo} WHERE iddocumento = ${id}`.execute(trx);
            return { estado: 200, cuerpo: { id, titulo: nuevo, archivo } satisfies Documento };
          },
        );
        return reply.code(estado).send(cuerpo);
      });

      deDocumentos.delete(RUTA_DOCUMENTO, async ({ params, body, log }, reply) => {
        const ids = idsDocumento.safeParse(params);
        if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
        const { data } = baseDocumentoSchema.safeParse(body);
        if (!data) return reply.code(SIN_LA_BASE.estado).send(SIN_LA_BASE.cuerpo);
        let borrar = { nombre: "", ficheros: [] as string[] };
        const { estado, cuerpo } = await sobreDocumento(
          base(),
          ids.data,
          data.base,
          async (trx, { id, nombreanexo }, { nombre }) => {
            await sql`DELETE FROM noconformidades_legacy.tbdocumentosauditorias
              WHERE iddocumento = ${id}`.execute(trx);
            borrar = { nombre, ficheros: nombreanexo ? [nombreanexo] : [] };
            return { estado: 200, cuerpo: {} };
          },
        );
        if (estado !== 200) return reply.code(estado).send(cuerpo);
        const { compartidos, fallidos } = await borrarFicheros(
          base(),
          carpeta,
          log,
          ids.data.id,
          borrar,
        );
        if (compartidos > 0) {
          return { ficheroEliminado: false, aviso: COMPARTIDO } satisfies DocumentoEliminado;
        }
        return {
          ficheroEliminado: fallidos === 0,
          aviso: fallidos === 0 ? null : FICHERO_NO_ELIMINADO,
        } satisfies DocumentoEliminado;
      });
    });
  });
}
