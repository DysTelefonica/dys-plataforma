import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import pg from "pg";
import { z } from "zod";
import {
  type AccionCambiada,
  type AccionCreada,
  accionSchema,
  type CampoAccion,
  type EdicionAccion,
  edicionAccionSchema,
  MENSAJES_ACCION,
  type RechazoAccion,
  type ValoresAccion,
} from "../shared/acciones-proyecto.js";
import type { PersonaElegible } from "../shared/alta-proyecto.js";
import type { NcGuardada } from "../shared/edicion-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { DATOS_NO_VALIDOS, leerOpciones } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import {
  BORRADA,
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SIN_CAMBIOS,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion, guardarCalculoAccion, guardarEstado } from "./escritura.js";
import { ahoraEnMadrid, hoyEnMadrid } from "./fechas.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import { FALTA_GENERAL } from "./ficha-proyecto.js";
import {
  anotarHistorial,
  type EntradaHistorial,
  type FilaAccion,
  type FilaNc,
  leerNcBloqueada,
  textoHistorialAccion,
} from "./historial.js";
import { huellaAccion } from "./huella.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * El alta y la edición de una acción correctiva de una no conformidad de proyecto. Las citas `fichero:línea` son del
 * código del Access y «OA» es ACProyectoOperaciones.cls. Como en él, nada se copia a las NC vinculadas. Lo que se exporta
 * lo comparten las tareas (tareas-proyecto.ts) y el borrado de unas y otras (borrado-acciones-proyecto.ts).
 */

const RUTA = "/api/nc-proyecto/:id/acciones";
const RUTA_ACCION = "/api/nc-proyecto/:id/acciones/:accion";
const RUTA_EDICION = `${RUTA_ACCION}/edicion`;
const REPETIDA = "Ya hay otra acción igual en esta no conformidad";

/** Otra alta a la vez ha usado el mismo número: se calcula de nuevo. */
const NUMERACIONES = ["tbncaccioncorrectivas_numeracion", "tbncaccionesrealizadas_numeracion"];
const CAMPOS = accionSchema.keyof().options;

/** Lo que se compara y se guarda de un campo: leído como en el alta o, si así no vale, tal cual. */
export const lector =
  <C extends string>(esquema: { shape: Record<C, z.ZodType> }) =>
  (valores: Record<string, unknown>, campo: C) =>
    esquema.shape[campo].safeParse(valores[campo]).data ?? valores[campo];
const leido = lector(accionSchema);

export const noValida = (campos: Record<string, string>): Respuesta => ({
  estado: 400,
  cuerpo: { error: DATOS_NO_VALIDOS, campos },
});

/** El responsable pedido, entre los que se ofrecen. Uno antiguo que ya no se ofrece vale si no se cambia. */
export function elegirResponsable(
  responsables: PersonaElegible[],
  pedido: unknown,
  cambia: boolean,
): { elegido?: PersonaElegible | undefined; rechazado: boolean } {
  const elegido = responsables.find(({ valor }) => valor.trim() === pedido);
  return { elegido, rechazado: pedido !== "" && !elegido && cambia };
}

/** Por qué no se pueden cambiar sus acciones. */
function impedimento(nc: FilaNc): string | undefined {
  if (nc.borrado !== 0) return BORRADA;
  // Si la original ya no existe, no tiene código y es como si no estuviera vinculada, como en la ficha.
  const original = nc.codigonoconformidadasociada;
  if (original === null) return undefined;
  return `Está vinculada a ${original}. Sus acciones y tareas se copiaron al darla de alta y no se pueden cambiar.`;
}

/** Una acción como la necesita su histórico; `undefined` si no existe. */
export async function leerAccion(
  db: Kysely<Database>,
  id: number,
  bloqueo = sql``,
): Promise<FilaAccion | undefined> {
  const { rows } = await sql<FilaAccion>`
    SELECT a.idaccioncorrectiva, a.idnoconformidad, a.naccion, a.accioncorrectiva,
      -- Con su hora, como la escribe el Access.
      to_char(a.fechaaccioncorrectiva, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechaaccioncorrectiva,
      a.estado, ${dia(sql`a.fechainicialminima`)} AS fechainicialminima,
      ${dia(sql`a.fechafinalultima`)} AS fechafinalultima,
      ${dia(sql`a.fechafinprevistaultima`)} AS fechafinprevistaultima,
      a.notas, a.responsable
    FROM noconformidades_legacy.tbncaccioncorrectivas a
    WHERE a.idaccioncorrectiva = ${id} ${bloqueo}`.execute(db);
  return rows[0];
}

export const valoresDe = (accion: FilaAccion): ValoresAccion => ({
  accion: String(accion.accioncorrectiva ?? ""),
  responsable: String(accion.responsable ?? ""),
  notas: String(accion.notas ?? ""),
});

/** Lo guardado ya no es la `base`. */
export const accionDistinta = (base: ValoresAccion, valores: ValoresAccion): boolean =>
  CAMPOS.some((c) => leido(base, c) !== leido(valores, c));

/** Sus tareas, por su número, cuántos documentos y replanificaciones tienen entre todas, y la huella de todo. */
export async function leerLoDeSusTareas(
  db: Kysely<Database>,
  accion: number,
): Promise<Omit<EdicionAccion, "numero" | "valores">> {
  const { rows } = await sql<Omit<EdicionAccion, "numero" | "valores">>`
    WITH suyas AS (SELECT idaccionrealizada, naccion
      FROM noconformidades_legacy.tbncaccionesrealizadas WHERE idaccioncorrectiva = ${accion})
    SELECT (SELECT coalesce(json_agg(idaccionrealizada
        ORDER BY naccion NULLS FIRST, idaccionrealizada), '[]') FROM suyas) AS tareas,
      (SELECT count(*)::int FROM noconformidades_legacy.tbncdocumentos
        JOIN suyas USING (idaccionrealizada)) AS documentos,
      (SELECT count(*)::int FROM noconformidades_legacy.tbreplanificacionesproyecto
        JOIN suyas USING (idaccionrealizada)) AS replanificaciones,
      ${huellaAccion(accion)} AS huella`.execute(db);
  if (!rows[0]) throw new Error("No se han podido leer las tareas de la acción");
  return rows[0];
}

/** Los valores que se guardan, o todo lo que falta o no vale. Sin `guardada`, es un alta. */
async function comprobar(
  trx: Transaction<Database>,
  nc: number,
  peticion: Record<string, unknown>,
  responsables: PersonaElegible[],
  guardada?: { id: number; valores: ValoresAccion },
): Promise<{ valores: ValoresAccion } | Respuesta> {
  const cambia = (campo: CampoAccion) =>
    !guardada || leido(peticion, campo) !== leido(guardada.valores, campo);
  const { data, error } = accionSchema.safeParse(peticion);
  const campos: RechazoAccion["campos"] = {};
  for (const { path } of error?.issues ?? []) {
    const campo = path[0] as CampoAccion;
    campos[campo] = MENSAJES_ACCION[campo];
  }
  const pedido = leido(peticion, "responsable");
  const { elegido, rechazado } = elegirResponsable(responsables, pedido, cambia("responsable"));
  if (rechazado) campos.responsable = MENSAJES_ACCION.responsable;
  if (!campos.accion && cambia("accion")) {
    // OA:17-55 y 75-98: sin distinguir mayúsculas. Se compara el texto que se va a guardar.
    const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbncaccioncorrectivas
      WHERE idnoconformidad = ${nc} AND idaccioncorrectiva <> ${guardada?.id ?? 0}
        AND lower(accioncorrectiva) = lower(${leido(peticion, "accion")})`.execute(trx);
    if (rows.length > 0) campos.accion = REPETIDA;
  }
  if (!data || Object.keys(campos).length > 0) return noValida(campos);
  return { valores: { ...data, responsable: elegido?.valor ?? data.responsable } };
}

/**
 * Lo ya escrito: la acción que hay que recalcular (si se ha borrado, no cambia nada), lo que se anota, en orden, y, si es
 * un alta, lo creado.
 */
type Escrita = {
  accion: number;
  entradas: Omit<EntradaHistorial, "persona">[];
  creada?: { id: number; numero: number };
};
/** Con la NC ya bloqueada: escribe la acción o la tarea, o dice por qué no. */
export type Cambio = (trx: Transaction<Database>, nc: number) => Promise<Escrita | Respuesta>;

/** Una acción o una tarea de esa NC, su histórico y lo que hay que recalcular: todo o nada. */
export const escribir = (
  db: Kysely<Database>,
  id: number,
  persona: number,
  cambio: Cambio,
): Promise<Respuesta> =>
  enTransaccion(db, NUMERACIONES, async (trx) => {
    const nc = await leerNcBloqueada(trx, id);
    if (!nc) return rechazo(404, NO_EXISTE);
    const motivo = impedimento(nc);
    if (motivo) return rechazo(409, motivo);
    const escrita = await cambio(trx, id);
    if ("cuerpo" in escrita) return escrita;

    const { accion, entradas, creada } = escrita;
    for (const entrada of entradas) await anotarHistorial(trx, { persona, ...entrada });
    const hoy = hoyEnMadrid();
    await guardarCalculoAccion(trx, accion, hoy);
    await guardarEstado(trx, id, hoy);
    const ncDespues = await leerNcBloqueada(trx, id);
    if (!ncDespues) throw new Error("Falta la no conformidad recién cambiada");
    const guardada: NcGuardada = {
      codigo: String(nc.codigonoconformidad),
      estadoAntes: nc.estado as string | null,
      estado: ncDespues.estado as string | null,
    };
    return creada
      ? { estado: 201, cuerpo: { ...creada, ...guardada } satisfies AccionCreada }
      : { estado: 200, cuerpo: guardada };
  });

/** La acción ya escrita; `antes`, si se ha editado, como estaba. */
async function escrita(
  trx: Transaction<Database>,
  id: number,
  antes: FilaAccion | null,
): Promise<Escrita> {
  const despues = await leerAccion(trx, id);
  if (!despues) throw new Error("Falta la acción recién guardada");
  return {
    accion: id,
    // OA:193, 226 y 238: se anota antes de recalcular, así que un alta queda sin estado ni fechas.
    entradas: [
      {
        de: "idac",
        id,
        titulo: `${antes ? "Edición" : "Alta"} de Acción Correctiva`,
        linea: textoHistorialAccion(antes, despues),
      },
    ],
    ...(!antes && { creada: { id, numero: Number(despues.naccion) } }),
  };
}

async function escribirAccion(...peticion: Parameters<typeof escribir>): Promise<Respuesta> {
  try {
    return await escribir(...peticion);
  } catch (error) {
    const repetida =
      error instanceof pg.DatabaseError && error.constraint === "tbncaccioncorrectivas_segunda";
    if (repetida) return noValida({ accion: REPETIDA });
    throw error;
  }
}

/** Si le falta algún dato general, el rechazo: el Access lo pide para añadir una acción y para añadir una tarea. */
export async function faltanDatos(
  trx: Transaction<Database>,
  nc: number,
  que: "acciones" | "tareas",
): Promise<Respuesta | undefined> {
  const { rows } = await sql<{ falta: boolean }>`SELECT ${FALTA_GENERAL} AS falta
    FROM noconformidades_legacy.tbnoconformidades n WHERE n.idnoconformidad = ${nc}`.execute(trx);
  // modFrmNCProyectoAccionesHelper.bas:17.
  if (!rows[0]?.falta) return undefined;
  return rechazo(409, `Faltan datos en «General». Complételos para poder añadir ${que}.`);
}

const crear =
  (peticion: Record<string, unknown>, responsables: PersonaElegible[]): Cambio =>
  async (trx, nc) => {
    const faltan = await faltanDatos(trx, nc, "acciones");
    if (faltan) return faltan;
    const comprobada = await comprobar(trx, nc, peticion, responsables);
    if ("cuerpo" in comprobada) return comprobada;
    const { accion, notas, responsable } = comprobada.valores;
    // OA:156-190; el número, FuncionesGenerales.bas:3650.
    const { rows } = await sql<{ id: number }>`
      INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
        (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva, notas, responsable)
      VALUES (${nc}, (SELECT coalesce(max(naccion), 0) + 1
          FROM noconformidades_legacy.tbncaccioncorrectivas WHERE idnoconformidad = ${nc}),
        ${accion}, ${ahoraEnMadrid()}, ${notas || null}, ${responsable || null})
      RETURNING idaccioncorrectiva AS id`.execute(trx);
    if (!rows[0]) throw new Error("No se ha creado la acción");
    return escrita(trx, rows[0].id, null);
  };

const editar =
  (
    id: number,
    base: ValoresAccion,
    peticion: Record<string, unknown>,
    responsables: PersonaElegible[],
  ): Cambio =>
  async (trx, nc) => {
    const antes = await leerAccion(trx, id, sql`FOR UPDATE`);
    if (antes?.idnoconformidad !== nc) return rechazo(404, NO_EXISTE);
    const valores = valoresDe(antes);
    if (accionDistinta(base, valores)) {
      const cuerpo: AccionCambiada = await conflicto(trx, id, { valores }, "idac");
      return { estado: 409, cuerpo };
    }
    const igual = (c: CampoAccion) => leido(peticion, c) === leido(valores, c);
    if (CAMPOS.every(igual)) return rechazo(409, SIN_CAMBIOS);
    const comprobada = await comprobar(trx, nc, peticion, responsables, { id, valores });
    if ("cuerpo" in comprobada) return comprobada;
    const { accion, notas, responsable } = comprobada.valores;
    // OA:208-225. Un texto que no se ha cambiado se queda como está, con los saltos y espacios que tuviera.
    await sql`UPDATE noconformidades_legacy.tbncaccioncorrectivas
      SET accioncorrectiva = ${igual("accion") ? valores.accion : accion},
        notas = ${(igual("notas") ? valores.notas : notas) || null}, responsable = ${responsable || null}
      WHERE idaccioncorrectiva = ${id}`.execute(trx);
    return escrita(trx, id, antes);
  };

export function registrarAccionesProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      rutas.post(RUTA, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      rutas.put(RUTA_ACCION, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      rutas.get(RUTA_EDICION, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      return;
    }

    rutas.get(RUTA_EDICION, async ({ params }, reply): Promise<EdicionAccion> => {
      const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const accion = await leerAccion(db, ids.data.accion);
      if (accion?.idnoconformidad !== ids.data.id)
        return reply.code(404).send({ error: NO_EXISTE });
      return {
        numero: Number(accion.naccion),
        valores: valoresDe(accion),
        ...(await leerLoDeSusTareas(db, ids.data.accion)),
      };
    });

    rutas.post(RUTA, async ({ identidad, params, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      // Lo que no es un objeto es un alta vacía.
      const peticion = z.looseObject({}).catch({}).parse(body);
      // Los responsables son los jefes de proyecto (FuncionesGenerales.bas:1763).
      const { jefes } = await leerOpciones(db);
      const cambio = crear(peticion, jefes);
      const { estado, cuerpo } = await escribirAccion(db, id.data, firmante(identidad), cambio);
      return reply.code(estado).send(cuerpo);
    });

    rutas.put(RUTA_ACCION, async ({ identidad, params, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const peticion = edicionAccionSchema.safeParse(body);
      if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
      const { base, valores } = peticion.data;
      const { jefes } = await leerOpciones(db);
      const cambio = editar(ids.data.accion, base, valores, jefes);
      const { estado, cuerpo } = await escribirAccion(db, ids.data.id, firmante(identidad), cambio);
      return reply.code(estado).send(cuerpo);
    });
  });
}
