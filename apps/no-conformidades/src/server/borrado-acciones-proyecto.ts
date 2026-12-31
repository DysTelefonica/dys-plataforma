import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type AccionCambiadaAlBorrar,
  type BaseBorradoAccion,
  type BaseBorradoTarea,
  borradoAccionSchema,
  borradoTareaSchema,
  type TareaCambiadaAlBorrar,
} from "../shared/borrado-acciones-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import {
  accionDistinta,
  type Cambio,
  escribir,
  leerAccion,
  leerLoDeSusTareas,
  valoresDe,
} from "./acciones-proyecto.js";
import { type ClaseNc, NC_PROYECTO } from "./clase-nc.js";
import { confirmadoEn } from "./confirmar.js";
import type { Database } from "./db.js";
import {
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { ID_NO_VALIDO, NO_EXISTE, type Origen, tabla } from "./ficha-comun.js";
import type { Carpeta, Trasladar } from "./fichero-proyecto.js";
import {
  type EntradaHistorial,
  type FilaReplanificacion,
  textoHistorialReplanificacion,
} from "./historial.js";
import { anotadoDespues, mismaHuella } from "./huella.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";
import { edicionDe, leerTarea, type Tarea, tareaDistinta } from "./tareas-proyecto.js";

/*
 * Borrar una tarea (ARProyectoOperaciones.cls:339 y ARAuditoriaOperaciones.cls:322) o una acción correctiva con sus tareas
 * (ACProyectoOperaciones.cls:299 y ACAuditoriaOperaciones.cls:281) de una no conformidad, de serie de proyecto; lo que
 * cambia en una de auditoría está en clase-nc.ts y fichero-auditoria.ts. El Access solo se lo impide a un técnico
 * (modFichaNCAcciones.bas:15). Las replanificaciones se van con su tarea y los números no se rehacen. A diferencia del
 * Access, queda en el histórico, con los títulos de ACProyectoOperaciones.cls:321 y ARProyectoOperaciones.cls:351, y los
 * documentos pasan a la NC en vez de perderse de vista.
 */

/** Lo que cabe en el título de un documento. */
const LARGO_TITULO = 255;

/** El número con el que se nombra una tarea; en el Access puede faltar el suyo o el de su acción. */
export const numeroDe = ({ numeroaccion, naccion }: Pick<Tarea, "numeroaccion" | "naccion">) =>
  numeroaccion === null || naccion === null ? "sin número" : `${numeroaccion}.${naccion}`;

/**
 * Los títulos con los que esos documentos pasan a la NC, que ya tiene los de `deLaNc`: `tbncdocumentos_sec` no deja que
 * se repitan. Se comparan como él, distinguiendo mayúsculas. Los que se repiten dicen de qué tarea eran.
 */
export function titulosConservados(
  documentos: { documento: string; tarea: string }[],
  deLaNc: string[],
): string[] {
  const todos = [...deLaNc, ...documentos.map((d) => d.documento)];
  const usados = new Set(todos);
  return documentos.map(({ documento, tarea }) => {
    if (todos.indexOf(documento) === todos.lastIndexOf(documento)) return documento;
    for (let n = 1; ; n++) {
      const final = n === 1 ? ` (tarea ${tarea})` : ` (tarea ${tarea}, ${n})`;
      // Por caracteres, como los cuenta la base.
      const titulo = [...documento].slice(0, LARGO_TITULO - final.length).join("") + final;
      if (usados.has(titulo)) continue;
      usados.add(titulo);
      return titulo;
    }
  });
}

/** Pasa a la NC los documentos de esas tareas. */
async function conservarDocumentos(
  trx: Transaction<Database>,
  { origen }: ClaseNc,
  nc: number,
  tareas: Tarea[],
  trasladar: Trasladar,
) {
  const numeros = new Map(tareas.map((t) => [Number(t.idaccionrealizada), numeroDe(t)]));
  const { rows } = await sql<{ id: number; documento: string; idTarea: number | null }>`
    SELECT iddocumento AS id, documento, idaccionrealizada AS "idTarea"
    FROM ${tabla(origen.documentos)}
    WHERE idnoconformidad = ${nc} OR idaccionrealizada = ANY(${[...numeros.keys()]}::integer[])
    ORDER BY iddocumento`.execute(trx);
  const deLaNc: string[] = [];
  const suyos: { id: number; documento: string; idTarea: number; tarea: string }[] = [];
  for (const { id, documento, idTarea } of rows) {
    const tarea = idTarea === null ? undefined : numeros.get(idTarea);
    if (idTarea === null || tarea === undefined) deLaNc.push(documento);
    else suyos.push({ id, documento, idTarea, tarea });
  }
  const titulos = titulosConservados(suyos, deLaNc);
  const conservados = suyos.map((d, i) => ({ ...d, titulo: titulos[i] ?? d.documento }));
  for (const documento of conservados) await trasladar(trx, nc, documento);
  return conservados;
}

/**
 * Antes de borrar esas tareas: conserva sus documentos, borra sus replanificaciones y da lo que se anota de ellas y de lo
 * que se va con cada una.
 */
async function vaciarTareas(
  trx: Transaction<Database>,
  clase: ClaseNc,
  nc: number,
  tareas: Tarea[],
  trasladar: Trasladar,
): Promise<string> {
  const documentos = await conservarDocumentos(trx, clase, nc, tareas, trasladar);
  const suyas = tabla(clase.origen.replanificaciones);
  const ids = tareas.map((t) => Number(t.idaccionrealizada));
  const { rows: replanificaciones } = await sql<FilaReplanificacion & { idTarea: number }>`
    SELECT idaccionrealizada AS "idTarea", ${dia(sql`fechaprevistaalinicio`)} AS fechaprevistaalinicio,
      ${dia(sql`fechaprevistareplanificada`)} AS fechaprevistareplanificada, observaciones
    FROM ${suyas}
    WHERE idaccionrealizada = ANY(${ids}::integer[]) ORDER BY idreplanificacion`.execute(trx);
  // Las de auditoría no tienen la clave ajena que se las llevaría con su tarea.
  await sql`DELETE FROM ${suyas} WHERE idaccionrealizada = ANY(${ids}::integer[])`.execute(trx);
  return tareas
    .flatMap((t) => [
      clase.textoTarea(null, t, "Eliminación"),
      ...replanificaciones
        .filter((r) => r.idTarea === t.idaccionrealizada)
        .map(({ idTarea: _, ...r }) => textoHistorialReplanificacion(r, "Eliminación")),
      ...documentos
        .filter((d) => d.idTarea === t.idaccionrealizada)
        .map(({ documento, titulo }) => {
          const nuevo = titulo === documento ? "" : `|Título nuevo:${titulo}`;
          return `\r\nDocumento conservado:${documento}${nuevo}`;
        }),
    ])
    .join("");
}

/** En lo borrado, como sus demás cambios, y en la NC, que es donde se puede leer: lo borrado ya no se abre. */
const anotado = (
  de: "idac" | "idar",
  id: number,
  nc: number,
  titulo: string,
  linea: string,
): Omit<EntradaHistorial, "persona">[] => [
  { de, id, titulo, linea },
  { de: "idnc", id: nc, titulo, linea },
];

/**
 * Bloquea esas tareas. Va antes de leerlas, y no en la misma consulta, para que la huella tenga ya lo que haya escrito
 * quien las tuviera bloqueadas.
 */
const bloquearTareas = (
  trx: Transaction<Database>,
  { tareas }: Origen,
  cuales: RawBuilder<unknown>,
) => sql`SELECT 1 FROM ${tabla(tareas)} WHERE ${cuales} FOR UPDATE`.execute(trx);

const borrarTarea =
  (clase: ClaseNc, id: number, base: BaseBorradoTarea, trasladar: Trasladar): Cambio =>
  async (trx, nc) => {
    const { origen } = clase;
    await bloquearTareas(trx, origen, sql`idaccionrealizada = ${id}`);
    const tarea = await leerTarea(trx, nc, id, sql``, origen);
    if (!tarea) return rechazo(404, NO_EXISTE);
    const ahora = edicionDe(tarea);
    if (tareaDistinta(base, ahora.valores) || !mismaHuella(base.huella, ahora.huella)) {
      const suyas = sql`l.idar = ${id} AND ${anotadoDespues(base.huella)}`;
      const cuerpo: TareaCambiadaAlBorrar = await conflicto(
        trx,
        suyas,
        ahora,
        "idar",
        undefined,
        origen.log,
      );
      return { estado: 409, cuerpo };
    }
    const linea = await vaciarTareas(trx, clase, nc, [tarea], trasladar);
    await sql`DELETE FROM ${tabla(origen.tareas)}
      WHERE idaccionrealizada = ${id}`.execute(trx);
    return {
      accion: Number(tarea.idaccioncorrectiva),
      entradas: anotado("idar", id, nc, "Eliminación de Acción Realizada", linea),
    };
  };

const borrarAccion =
  (clase: ClaseNc, id: number, base: BaseBorradoAccion, trasladar: Trasladar): Cambio =>
  async (trx, nc) => {
    const { origen } = clase;
    // Bloqueada, tampoco se le pueden añadir tareas.
    const accion = await leerAccion(trx, id, sql`FOR UPDATE`, origen);
    if (accion?.idnoconformidad !== nc) return rechazo(404, NO_EXISTE);
    await bloquearTareas(trx, origen, sql`idaccioncorrectiva = ${id}`);
    const { tareas: ids, ...suyo } = await leerLoDeSusTareas(trx, id, origen);
    const tareas: Tarea[] = [];
    for (const tarea of ids) {
      const fila = await leerTarea(trx, nc, tarea, sql``, origen);
      if (!fila) throw new Error("Falta una tarea de la acción que se borra");
      tareas.push(fila);
    }
    const valores = valoresDe(accion);
    // Los valores también: `/edicion` los lee antes que la huella.
    if (accionDistinta(base, valores) || !mismaHuella(base.huella, suyo.huella)) {
      // De una tarea que ya no está solo queda su histórico, que dice de qué acción era.
      const deElla = `\r\nIDAccionCorrectiva:${id}\r\n`;
      const suyas = sql`(l.idac = ${id} OR l.idar = ANY(${ids}::integer[])
        OR (l.idar IS NOT NULL AND strpos(l.linea, ${deElla}) > 0))
        AND ${anotadoDespues(base.huella)}`;
      const ahora = {
        numero: Number(accion.naccion),
        valores,
        ...suyo,
        tareas: tareas.map((t) => ({ id: Number(t.idaccionrealizada), ...edicionDe(t) })),
      };
      const cuerpo: AccionCambiadaAlBorrar = await conflicto(
        trx,
        suyas,
        ahora,
        "idac",
        undefined,
        origen.log,
      );
      return { estado: 409, cuerpo };
    }
    const linea =
      clase.textoAccion(null, accion, "Eliminación") +
      (await vaciarTareas(trx, clase, nc, tareas, trasladar));
    // Sus tareas se van con ella por la clave ajena.
    await sql`DELETE FROM ${tabla(origen.acciones)}
      WHERE idaccioncorrectiva = ${id}`.execute(trx);
    return {
      accion: id,
      entradas: anotado("idac", id, nc, "Eliminación de Acción Correctiva", linea),
    };
  };

/** Como `rutasAcciones`. `carpeta`, la de los documentos de esa clase. */
export function rutasBorradoAcciones(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
  carpeta: Carpeta | undefined,
): void {
  const rutaAccion = `${raiz}/:id/acciones/:accion`;
  const rutaTarea = `${raiz}/:id/tareas/:tarea`;
  if (!db) {
    for (const ruta of [rutaAccion, rutaTarea]) {
      rutas.delete(ruta, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    }
    return;
  }

  const borrar = (
    { identidad, log, headers }: FastifyRequest,
    id: number,
    cambio: (trasladar: Trasladar) => Cambio,
  ): Promise<Respuesta> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const persona = firmante(identidad);
    return clase.documentos.trasladando(carpeta, db, log, (trasladar) =>
      escribir(db, id, persona, cambio(trasladar), clase, true, confirmadoEn(headers)),
    );
  };

  rutas.delete(rutaAccion, async (request, reply) => {
    const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const peticion = borradoAccionSchema.safeParse(request.body);
    if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
    const { estado, cuerpo } = await borrar(request, ids.data.id, (trasladar) =>
      borrarAccion(clase, ids.data.accion, peticion.data.base, trasladar),
    );
    return reply.code(estado).send(cuerpo);
  });

  rutas.delete(rutaTarea, async (request, reply) => {
    const ids = z.object({ id: idSchema, tarea: idSchema }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const peticion = borradoTareaSchema.safeParse(request.body);
    if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
    const { estado, cuerpo } = await borrar(request, ids.data.id, (trasladar) =>
      borrarTarea(clase, ids.data.tarea, peticion.data.base, trasladar),
    );
    return reply.code(estado).send(cuerpo);
  });
}

export function registrarBorradoAccionesProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });
    rutasBorradoAcciones(rutas, db, "/api/nc-proyecto", NC_PROYECTO, undefined);
  });
}
