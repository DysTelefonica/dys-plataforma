import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type AccionCambiadaAlBorrar,
  type BaseBorradoAccion,
  borradoAccionSchema,
  borradoTareaSchema,
} from "../shared/borrado-acciones-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { ValoresTarea } from "../shared/tareas-proyecto.js";
import {
  accionDistinta,
  type Cambio,
  escribir,
  leerAccion,
  leerLoDeSusTareas,
  valoresDe,
} from "./acciones-proyecto.js";
import type { Database } from "./db.js";
import {
  conflicto,
  PETICION_NO_VALIDA,
  rechazo,
  SIN_BASE,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import {
  type EntradaHistorial,
  type FilaReplanificacion,
  textoHistorialAccion,
  textoHistorialReplanificacion,
  textoHistorialTarea,
} from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";
import { leerTarea, type Tarea, tareaCambiada } from "./tareas-proyecto.js";

/*
 * Borrar una tarea (ARProyectoOperaciones.cls:339) o una acción correctiva con sus tareas (ACProyectoOperaciones.cls:299)
 * de una no conformidad de proyecto. Las replanificaciones se van con su tarea por la clave ajena, y los números no se
 * rehacen. A diferencia del Access, queda en el histórico y los documentos pasan a la NC en vez de perderse de vista.
 */

const RUTA_ACCION = "/api/nc-proyecto/:id/acciones/:accion";
const RUTA_TAREA = "/api/nc-proyecto/:id/tareas/:tarea";
/** Lo que cabe en el título de un documento. */
const LARGO_TITULO = 255;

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

/** Pasa a la NC los documentos de esas tareas, que siguen diciendo de cuál eran. No toca ningún fichero. */
async function conservarDocumentos(trx: Transaction<Database>, nc: number, tareas: Tarea[]) {
  const numeros = new Map(
    tareas.map((t) => [Number(t.idaccionrealizada), `${t.numeroaccion}.${t.naccion}`]),
  );
  const { rows } = await sql<{ id: number; documento: string; idTarea: number | null }>`
    SELECT iddocumento AS id, documento, idaccionrealizada AS "idTarea"
    FROM noconformidades_legacy.tbncdocumentos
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
  for (const { id, titulo } of conservados) {
    await sql`UPDATE noconformidades_legacy.tbncdocumentos
      SET idnoconformidad = ${nc}, documento = ${titulo} WHERE iddocumento = ${id}`.execute(trx);
  }
  return conservados;
}

/** Antes de borrar esas tareas: conserva sus documentos y da lo que se anota de ellas y de lo que se va con cada una. */
async function vaciarTareas(
  trx: Transaction<Database>,
  nc: number,
  tareas: Tarea[],
): Promise<string> {
  const documentos = await conservarDocumentos(trx, nc, tareas);
  const ids = tareas.map((t) => Number(t.idaccionrealizada));
  const { rows: replanificaciones } = await sql<FilaReplanificacion & { idTarea: number }>`
    SELECT idaccionrealizada AS "idTarea", ${dia(sql`fechaprevistaalinicio`)} AS fechaprevistaalinicio,
      ${dia(sql`fechaprevistareplanificada`)} AS fechaprevistareplanificada, observaciones
    FROM noconformidades_legacy.tbreplanificacionesproyecto
    WHERE idaccionrealizada = ANY(${ids}::integer[]) ORDER BY idreplanificacion`.execute(trx);
  return tareas
    .flatMap((t) => [
      textoHistorialTarea(null, t, "Eliminación"),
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

const borrarTarea =
  (id: number, base: ValoresTarea): Cambio =>
  async (trx, nc) => {
    const tarea = await leerTarea(trx, nc, id, sql`FOR UPDATE OF t`);
    if (!tarea) return rechazo(404, NO_EXISTE);
    const cambiada = await tareaCambiada(trx, id, base, tarea);
    if (cambiada) return cambiada;
    const linea = await vaciarTareas(trx, nc, [tarea]);
    await sql`DELETE FROM noconformidades_legacy.tbncaccionesrealizadas
      WHERE idaccionrealizada = ${id}`.execute(trx);
    return {
      accion: Number(tarea.idaccioncorrectiva),
      entradas: anotado("idar", id, nc, "Eliminación de Acción Realizada", linea),
    };
  };

const borrarAccion =
  (id: number, base: BaseBorradoAccion): Cambio =>
  async (trx, nc) => {
    // Bloqueada, tampoco se le pueden añadir tareas.
    const accion = await leerAccion(trx, id, sql`FOR UPDATE`);
    if (accion?.idnoconformidad !== nc) return rechazo(404, NO_EXISTE);
    const valores = valoresDe(accion);
    const { tareas: ids } = await leerLoDeSusTareas(trx, id);
    const otras = [
      ...ids.filter((t) => !base.tareas.includes(t)),
      ...base.tareas.filter((t) => !ids.includes(t)),
    ];
    const ahora = { valores, tareas: ids };
    let cuerpo: AccionCambiadaAlBorrar | undefined;
    if (accionDistinta(base, valores)) cuerpo = await conflicto(trx, id, ahora, "idac");
    // Quién ha añadido o quitado tareas lo dice el histórico de ellas.
    else if (otras.length > 0) cuerpo = await conflicto(trx, otras, ahora, "idar", "esta acción");
    if (cuerpo) return { estado: 409, cuerpo };

    const tareas: Tarea[] = [];
    for (const tarea of ids) {
      const fila = await leerTarea(trx, nc, tarea, sql`FOR UPDATE OF t`);
      if (!fila) throw new Error("Falta una tarea de la acción que se borra");
      tareas.push(fila);
    }
    const linea =
      textoHistorialAccion(null, accion, "Eliminación") + (await vaciarTareas(trx, nc, tareas));
    // Sus tareas se van con ella por la clave ajena.
    await sql`DELETE FROM noconformidades_legacy.tbncaccioncorrectivas
      WHERE idaccioncorrectiva = ${id}`.execute(trx);
    return {
      accion: id,
      entradas: anotado("idac", id, nc, "Eliminación de Acción Correctiva", linea),
    };
  };

export function registrarBorradoAccionesProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const ruta of [RUTA_ACCION, RUTA_TAREA]) {
        rutas.delete(ruta, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      }
      return;
    }

    rutas.delete(RUTA_ACCION, async ({ identidad, params, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const peticion = borradoAccionSchema.safeParse(body);
      if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
      const cambio = borrarAccion(ids.data.accion, peticion.data.base);
      const { estado, cuerpo } = await escribir(db, ids.data.id, firmante(identidad), cambio);
      return reply.code(estado).send(cuerpo);
    });

    rutas.delete(RUTA_TAREA, async ({ identidad, params, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const ids = z.object({ id: idSchema, tarea: idSchema }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const peticion = borradoTareaSchema.safeParse(body);
      if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
      const cambio = borrarTarea(ids.data.tarea, peticion.data.base);
      const { estado, cuerpo } = await escribir(db, ids.data.id, firmante(identidad), cambio);
      return reply.code(estado).send(cuerpo);
    });
  });
}
