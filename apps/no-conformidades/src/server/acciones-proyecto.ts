import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import pg from "pg";
import { z } from "zod";
import {
  type AccionCambiada,
  accionSchema,
  type CampoAccion,
  type EdicionAccion,
  edicionAccionSchema,
  MENSAJES_ACCION,
  type RechazoAccion,
  type ValoresAccion,
} from "../shared/acciones-proyecto.js";
import type { PersonaElegible } from "../shared/alta-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { type ClaseNc, type FilaComun, NC_PROYECTO, guardada as ncGuardada } from "./clase-nc.js";
import { DATOS_NO_VALIDOS } from "./datos-proyecto.js";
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
import { hoyEnMadrid } from "./fechas.js";
import { ID_NO_VALIDO, NO_EXISTE, type Origen, tabla } from "./ficha-comun.js";
import { PROYECTO } from "./ficha-proyecto.js";
import { anotarHistorial, type EntradaHistorial, type FilaAccion } from "./historial.js";
import { huellaAccion } from "./huella.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * El alta y la edición de una acción correctiva de una no conformidad, de serie de proyecto; lo que cambia en una de
 * auditoría está en clase-nc.ts. Las citas `fichero:línea` son del código del Access y «OA» es ACProyectoOperaciones.cls;
 * ACAuditoriaOperaciones.cls hace lo mismo con las de auditoría. Como en él, nada se copia a las NC vinculadas. Lo que se
 * exporta lo comparten las tareas (tareas-proyecto.ts) y el borrado de unas y otras (borrado-acciones-proyecto.ts).
 */

const SIN_RESPONSABLE = "Elija el responsable";
const REPETIDA = "Ya hay otra acción igual en esta no conformidad";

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

/** Una acción como la necesita su histórico; `undefined` si no existe. */
export async function leerAccion(
  db: Kysely<Database>,
  id: number,
  bloqueo = sql``,
  { acciones, clave }: Origen = PROYECTO,
): Promise<FilaAccion | undefined> {
  const { rows } = await sql<FilaAccion>`
    SELECT a.idaccioncorrectiva, ${sql.ref(`a.${clave}`)} AS idnoconformidad, a.naccion, a.accioncorrectiva,
      -- Con su hora, como la escribe el Access.
      to_char(a.fechaaccioncorrectiva, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechaaccioncorrectiva,
      a.estado, ${dia(sql`a.fechainicialminima`)} AS fechainicialminima,
      ${dia(sql`a.fechafinalultima`)} AS fechafinalultima,
      ${dia(sql`a.fechafinprevistaultima`)} AS fechafinprevistaultima,
      a.notas, a.responsable
    FROM ${tabla(acciones)} a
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

/** Lo que da `/edicion`: en una de auditoría no hay huella, porque sus acciones y sus tareas no se borran. */
export type ConHuellaSiEsDeProyecto<T extends { huella: string }> = Omit<T, "huella"> & {
  huella?: string | undefined;
};

type LoDeSusTareas = Omit<EdicionAccion, "numero" | "valores">;

/**
 * Sus tareas, por su número, cuántos documentos y replanificaciones tienen entre todas y, si es de proyecto, la huella de
 * todo.
 */
export async function leerLoDeSusTareas(
  db: Kysely<Database>,
  accion: number,
): Promise<LoDeSusTareas>;
export async function leerLoDeSusTareas(
  db: Kysely<Database>,
  accion: number,
  origen: Origen,
): Promise<ConHuellaSiEsDeProyecto<LoDeSusTareas>>;
export async function leerLoDeSusTareas(
  db: Kysely<Database>,
  accion: number,
  origen = PROYECTO,
): Promise<ConHuellaSiEsDeProyecto<LoDeSusTareas>> {
  const { tareas, documentos, replanificaciones } = origen;
  const { rows } = await sql<ConHuellaSiEsDeProyecto<LoDeSusTareas>>`
    WITH suyas AS (SELECT idaccionrealizada, naccion
      FROM ${tabla(tareas)} WHERE idaccioncorrectiva = ${accion})
    SELECT (SELECT coalesce(json_agg(idaccionrealizada
        ORDER BY naccion NULLS FIRST, idaccionrealizada), '[]') FROM suyas) AS tareas,
      (SELECT count(*)::int FROM ${tabla(documentos)}
        JOIN suyas USING (idaccionrealizada)) AS documentos,
      (SELECT count(*)::int FROM ${tabla(replanificaciones)}
        JOIN suyas USING (idaccionrealizada)) AS replanificaciones
      ${origen === PROYECTO ? sql`, ${huellaAccion(accion)} AS huella` : sql``}`.execute(db);
  if (!rows[0]) throw new Error("No se han podido leer las tareas de la acción");
  return rows[0];
}

/** Los valores que se guardan, o todo lo que falta o no vale. Sin `guardada`, es un alta. */
async function comprobar(
  trx: Transaction<Database>,
  { origen: { acciones, clave } }: ClaseNc,
  nc: number,
  peticion: Record<string, unknown>,
  ofrecidos: PersonaElegible[],
  propuesto: string | undefined,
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
  // El que se propone vale aunque no se ofrezca: el de una NC de auditoría se puede escribir a mano.
  const responsables = propuesto
    ? [...ofrecidos, { id: 0, valor: propuesto, nombre: propuesto }]
    : ofrecidos;
  const { elegido, rechazado } = elegirResponsable(responsables, pedido, cambia("responsable"));
  if (rechazado) campos.responsable = MENSAJES_ACCION.responsable;
  // Una antigua que ya estaba sin responsable se puede cambiar en lo demás.
  if (propuesto !== undefined && pedido === "" && cambia("responsable")) {
    campos.responsable = SIN_RESPONSABLE;
  }
  if (!campos.accion && cambia("accion")) {
    // OA:17-55 y 75-98: sin distinguir mayúsculas. Se compara el texto que se va a guardar.
    const { rows } = await sql`SELECT 1 FROM ${tabla(acciones)}
      WHERE ${sql.ref(clave)} = ${nc} AND idaccioncorrectiva <> ${guardada?.id ?? 0}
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
/** Con la NC ya bloqueada, que es `fila`: escribe la acción o la tarea, o dice por qué no. */
export type Cambio = (
  trx: Transaction<Database>,
  nc: number,
  fila: FilaComun,
) => Promise<Escrita | Respuesta>;

/**
 * Una acción o una tarea de esa NC, su histórico y lo que hay que recalcular: todo o nada. `conFichero`, si además se
 * guarda una evidencia.
 */
export const escribir = (
  db: Kysely<Database>,
  id: number,
  persona: number,
  cambio: Cambio,
  clase = NC_PROYECTO,
  conFichero = false,
): Promise<Respuesta> => {
  const { origen, calculo, documentos } = clase;
  // Otra alta a la vez ha usado el mismo número: se calcula de nuevo.
  const numeraciones = [`${origen.acciones}_numeracion`, `${origen.tareas}_numeracion`];
  return enTransaccion(db, numeraciones, async (trx) => {
    if (conFichero) await documentos.bloquear(trx, id);
    const nc = await clase.leer(trx, id);
    if (!nc) return rechazo(404, NO_EXISTE);
    const motivo = nc.borrado !== 0 ? BORRADA : clase.sinAcciones(nc);
    if (motivo) return rechazo(409, motivo);
    const escrita = await cambio(trx, id, nc);
    if ("cuerpo" in escrita) return escrita;

    const { accion, entradas, creada } = escrita;
    for (const entrada of entradas) {
      await anotarHistorial(trx, { persona, ...entrada, log: origen.log });
    }
    const hoy = hoyEnMadrid();
    await guardarCalculoAccion(trx, accion, hoy, origen);
    await guardarEstado(trx, id, hoy, origen, calculo);
    const ncDespues = await clase.leer(trx, id);
    if (!ncDespues) throw new Error("Falta la no conformidad recién cambiada");
    const respuesta = ncGuardada(clase, nc, ncDespues);
    // El identificador y el número son los de lo creado, también si la NC responde con los suyos.
    return creada ? { estado: 201, cuerpo: { ...respuesta.cuerpo, ...creada } } : respuesta;
  });
};

/** La acción ya escrita; `antes`, si se ha editado, como estaba. */
async function escrita(
  trx: Transaction<Database>,
  { origen, anotaEstadoAccion, textoAccion }: ClaseNc,
  id: number,
  antes: FilaAccion | null,
): Promise<Escrita> {
  const despues = await leerAccion(trx, id, sql``, origen);
  if (!despues) throw new Error("Falta la acción recién guardada");
  if (anotaEstadoAccion) {
    // Solo el estado: las fechas las recalcula después de anotarla.
    await guardarCalculoAccion(trx, id, hoyEnMadrid(), origen);
    despues.estado = (await leerAccion(trx, id, sql``, origen))?.estado ?? null;
  }
  return {
    accion: id,
    entradas: [
      {
        de: "idac",
        id,
        titulo: `${antes ? "Edición" : "Alta"} de Acción Correctiva`,
        linea: textoAccion(antes, despues),
      },
    ],
    ...(!antes && { creada: { id, numero: Number(despues.naccion) } }),
  };
}

async function escribirAccion(...peticion: Parameters<typeof escribir>): Promise<Respuesta> {
  try {
    return await escribir(...peticion);
  } catch (error) {
    // Las de auditoría no tienen fecha, y sin ella su índice no lo impide.
    const repetida =
      error instanceof pg.DatabaseError && error.constraint === "tbncaccioncorrectivas_segunda";
    if (repetida) return noValida({ accion: REPETIDA });
    throw error;
  }
}

/** Si le falta algún dato general, el rechazo: el Access lo pide para añadir una acción y para añadir una tarea. */
export async function faltanDatos(
  trx: Transaction<Database>,
  { faltaGeneral, origen }: ClaseNc,
  nc: number,
  que: "acciones" | "tareas",
): Promise<Respuesta | undefined> {
  const { rows } = await sql<{ falta: boolean }>`SELECT ${faltaGeneral} AS falta
    FROM ${tabla(origen.nc)} n WHERE ${sql.ref(`n.${origen.clave}`)} = ${nc}`.execute(trx);
  // modFrmNCProyectoAccionesHelper.bas:17.
  if (!rows[0]?.falta) return undefined;
  return rechazo(409, `Faltan datos en «General». Complételos para poder añadir ${que}.`);
}

const crear =
  (clase: ClaseNc, recibida: Record<string, unknown>, responsables: PersonaElegible[]): Cambio =>
  async (trx, nc, fila) => {
    const faltan = await faltanDatos(trx, clase, nc, "acciones");
    if (faltan) return faltan;
    const propuesto = clase.responsablePropuesto(fila);
    // Si no llega, el que se propone; vacío es que se ha quitado.
    const peticion = { responsable: propuesto, ...recibida };
    const comprobada = await comprobar(trx, clase, nc, peticion, responsables, propuesto);
    if ("cuerpo" in comprobada) return comprobada;
    const { accion, notas, responsable } = comprobada.valores;
    // OA:156-190; el número, FuncionesGenerales.bas:3650.
    const { acciones, clave } = clase.origen;
    const { rows } = await sql<{ id: number }>`
      INSERT INTO ${tabla(acciones)}
        (${sql.ref(clave)}, naccion, accioncorrectiva, fechaaccioncorrectiva, notas, responsable)
      VALUES (${nc}, (SELECT coalesce(max(naccion), 0) + 1
          FROM ${tabla(acciones)} WHERE ${sql.ref(clave)} = ${nc}),
        ${accion}, ${clase.fechaAccion()}, ${notas || null}, ${responsable || null})
      RETURNING idaccioncorrectiva AS id`.execute(trx);
    if (!rows[0]) throw new Error("No se ha creado la acción");
    return escrita(trx, clase, rows[0].id, null);
  };

const editar =
  (
    clase: ClaseNc,
    id: number,
    base: ValoresAccion,
    peticion: Record<string, unknown>,
    responsables: PersonaElegible[],
  ): Cambio =>
  async (trx, nc, fila) => {
    const { origen } = clase;
    const antes = await leerAccion(trx, id, sql`FOR UPDATE`, origen);
    if (antes?.idnoconformidad !== nc) return rechazo(404, NO_EXISTE);
    const valores = valoresDe(antes);
    if (accionDistinta(base, valores)) {
      const cuerpo: AccionCambiada = await conflicto(
        trx,
        id,
        { valores },
        "idac",
        undefined,
        origen.log,
      );
      return { estado: 409, cuerpo };
    }
    const igual = (c: CampoAccion) => leido(peticion, c) === leido(valores, c);
    if (CAMPOS.every(igual)) return rechazo(409, SIN_CAMBIOS);
    const propuesto = clase.responsablePropuesto(fila);
    const guardada = { id, valores };
    const comprobada = await comprobar(trx, clase, nc, peticion, responsables, propuesto, guardada);
    if ("cuerpo" in comprobada) return comprobada;
    const { accion, notas, responsable } = comprobada.valores;
    // OA:208-225. Un texto que no se ha cambiado se queda como está, con los saltos y espacios que tuviera.
    await sql`UPDATE ${tabla(origen.acciones)}
      SET accioncorrectiva = ${igual("accion") ? valores.accion : accion},
        notas = ${(igual("notas") ? valores.notas : notas) || null}, responsable = ${responsable || null}
      WHERE idaccioncorrectiva = ${id}`.execute(trx);
    return escrita(trx, clase, id, antes);
  };

/** `rutas`: un contexto donde ya se comprueba el permiso. `raiz`: de dónde cuelgan, `/api/nc-<clase>`. */
export function rutasAcciones(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
): void {
  const ruta = `${raiz}/:id/acciones`;
  const rutaAccion = `${ruta}/:accion`;
  const rutaEdicion = `${rutaAccion}/edicion`;
  if (!db) {
    rutas.post(ruta, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    rutas.put(rutaAccion, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    rutas.get(rutaEdicion, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    return;
  }

  rutas.get(
    rutaEdicion,
    async ({ params }, reply): Promise<ConHuellaSiEsDeProyecto<EdicionAccion>> => {
      const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(params);
      if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const accion = await leerAccion(db, ids.data.accion, sql``, clase.origen);
      if (accion?.idnoconformidad !== ids.data.id)
        return reply.code(404).send({ error: NO_EXISTE });
      return {
        numero: Number(accion.naccion),
        valores: valoresDe(accion),
        ...(await leerLoDeSusTareas(db, ids.data.accion, clase.origen)),
      };
    },
  );

  rutas.post(ruta, async ({ identidad, params, body }, reply) => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    // Lo que no es un objeto es un alta vacía.
    const peticion = z.looseObject({}).catch({}).parse(body);
    const cambio = crear(clase, peticion, await clase.responsables(db));
    const persona = firmante(identidad);
    const { estado, cuerpo } = await escribirAccion(db, id.data, persona, cambio, clase);
    return reply.code(estado).send(cuerpo);
  });

  rutas.put(rutaAccion, async ({ identidad, params, body }, reply) => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const peticion = edicionAccionSchema.safeParse(body);
    if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
    const { base, valores } = peticion.data;
    const cambio = editar(clase, ids.data.accion, base, valores, await clase.responsables(db));
    const persona = firmante(identidad);
    const { estado, cuerpo } = await escribirAccion(db, ids.data.id, persona, cambio, clase);
    return reply.code(estado).send(cuerpo);
  });
}

export function registrarAccionesProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });
    rutasAcciones(rutas, db, "/api/nc-proyecto", NC_PROYECTO);
  });
}
