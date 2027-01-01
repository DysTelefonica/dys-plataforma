import { ahoraEnMadrid } from "@dys/correos";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import { z } from "zod";
import type { PersonaElegible } from "../shared/alta-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import {
  type CampoTarea,
  type EdicionTarea,
  edicionTareaSchema,
  MENSAJES_TAREA,
  type RechazoTarea,
  type TareaCambiada,
  tareaSchema,
  type ValoresTarea,
} from "../shared/tareas-proyecto.js";
import {
  type Cambio,
  elegirResponsable,
  escribir,
  faltanDatos,
  lector,
  leerAccion,
  noValida,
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
  SIN_CAMBIOS,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { hoyEnMadrid } from "./fechas.js";
import { estadoTarea, ID_NO_VALIDO, NO_EXISTE, type Origen, tabla } from "./ficha-comun.js";
import {
  aceptarFormularios,
  type Carpeta,
  comprobarDocumento,
  conFichero,
  ficheroDe,
  type GuardarDocumento,
  partesDe,
  textoDe,
  titulosDeNc,
} from "./fichero-proyecto.js";
import { type FilaTarea, textoHistorialReplanificacion } from "./historial.js";
import { huellaTarea } from "./huella.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * El alta y la edición de una tarea de una acción correctiva de una no conformidad, de serie de proyecto, con su
 * replanificación; lo que cambia en una de auditoría está en clase-nc.ts. Las citas `fichero:línea` son del código del
 * Access; «OT» es ARProyectoOperaciones.cls; «FT», modFichaNCAR.bas, y «OR», ReplanificacionesProyectoOperaciones.cls.
 * ARAuditoriaOperaciones.cls:125-321 guarda lo mismo que «OT», pero sin comprobar nada: aquí se comprueba igual (D-62).
 */

const REPETIDA = "Ya hay otra tarea igual en esta acción";
const FUTURA = "No puede ser posterior a hoy";

const CAMPOS = tareaSchema.keyof().options;
const leido = lector(tareaSchema);

/** Una tarea como la necesita su histórico, y lo que hace falta de su acción y de lo que tiene. */
export type Tarea = FilaTarea & {
  numeroaccion: number | null;
  responsableaccion: string | null;
  documentos: number;
  replanificaciones: number;
  huella: string;
};

/** `undefined` si no existe o no es de esa NC. */
export async function leerTarea(
  db: Kysely<Database>,
  nc: number,
  id: number,
  bloqueo: RawBuilder<unknown>,
  origen: Origen,
): Promise<Tarea | undefined> {
  const { acciones, tareas, clave, documentos, replanificaciones } = origen;
  const { rows } = await sql<Tarea>`
    SELECT t.idaccionrealizada, t.idaccioncorrectiva, t.naccion, t.accionrealizada,
      -- Con su hora, como la escribe el Access.
      to_char(t.fechaaccionrealizada, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechaaccionrealizada,
      ${dia(sql`t.fechainicio`)} AS fechainicio, ${dia(sql`t.fechafinprevista`)} AS fechafinprevista,
      ${dia(sql`t.fechafinreal`)} AS fechafinreal, t.estado, t.notas, t.responsable,
      a.naccion AS numeroaccion, a.responsable AS responsableaccion,
      (SELECT count(*)::int FROM ${tabla(documentos)} d
        WHERE d.idaccionrealizada = t.idaccionrealizada) AS documentos,
      (SELECT count(*)::int FROM ${tabla(replanificaciones)} r
        WHERE r.idaccionrealizada = t.idaccionrealizada) AS replanificaciones,
      ${huellaTarea(origen)} AS huella
    FROM ${tabla(tareas)} t
    JOIN ${tabla(acciones)} a USING (idaccioncorrectiva)
    WHERE t.idaccionrealizada = ${id} AND ${sql.ref(`a.${clave}`)} = ${nc} ${bloqueo}`.execute(db);
  return rows[0];
}

const valoresDe = (t: FilaTarea): ValoresTarea => ({
  tarea: String(t.accionrealizada ?? ""),
  inicio: String(t.fechainicio ?? ""),
  finPrevisto: String(t.fechafinprevista ?? ""),
  finReal: String(t.fechafinreal ?? ""),
  responsable: String(t.responsable ?? ""),
  notas: String(t.notas ?? ""),
});

/** El documento que llega con la tarea (D-31). `propuesto`: su título es el nombre del fichero, no lo ha escrito nadie. */
type Evidencia = { titulo: string; propuesto: boolean; fichero: File; guardar: GuardarDocumento };

/** Lo guardado ya no es la `base`. */
export const tareaDistinta = (base: ValoresTarea, valores: ValoresTarea): boolean =>
  CAMPOS.some((c) => leido(base, c) !== leido(valores, c));

export const edicionDe = (tarea: Tarea): EdicionTarea => ({
  numero: Number(tarea.naccion),
  accion: { id: Number(tarea.idaccioncorrectiva), numero: Number(tarea.numeroaccion) },
  valores: valoresDe(tarea),
  documentos: tarea.documentos,
  replanificaciones: tarea.replanificaciones,
  huella: tarea.huella,
});

type Guardada = { id: number; valores: ValoresTarea; documentos: number; motivo: string };

/** Lo que se guarda, o todo lo que falta o no vale. Sin `guardada`, es un alta. */
async function comprobar(
  trx: Transaction<Database>,
  { origen, responsableLibre }: ClaseNc,
  nc: number,
  accion: { id: number; responsable: string },
  peticion: Record<string, unknown>,
  responsables: PersonaElegible[],
  guardada?: Guardada,
  evidencia?: Evidencia,
): Promise<{ valores: ValoresTarea } | Respuesta> {
  const antes = guardada?.valores;
  const cambia = (campo: CampoTarea) => !antes || leido(peticion, campo) !== leido(antes, campo);
  const { data, error } = tareaSchema.safeParse(peticion);
  const campos: RechazoTarea["campos"] = {};
  for (const { path } of error?.issues ?? []) {
    const campo = path[0] as CampoTarea;
    campos[campo] = MENSAJES_TAREA[campo];
  }
  const pedido = leido(peticion, "responsable");
  const { elegido, mensaje } = elegirResponsable(
    responsables,
    pedido,
    cambia("responsable"),
    responsableLibre,
  );
  if (mensaje) campos.responsable = mensaje;
  if (!campos.tarea && cambia("tarea")) {
    // OT:75-97 y 415-450: sin distinguir mayúsculas. Se compara el texto que se va a guardar.
    const { rows } = await sql`SELECT 1 FROM ${tabla(origen.tareas)}
      WHERE idaccioncorrectiva = ${accion.id} AND idaccionrealizada <> ${guardada?.id ?? 0}
        AND lower(accionrealizada) = lower(${leido(peticion, "tarea")})`.execute(trx);
    if (rows.length > 0) campos.tarea = REPETIDA;
  }

  // Las fechas se comprueban siempre, aunque no cambien. Una que no se ha podido leer ya tiene su mensaje.
  const fecha = (campo: "inicio" | "finPrevisto" | "finReal") =>
    tareaSchema.shape[campo].safeParse(peticion[campo]).data;
  const [inicio, finPrevisto, finReal] = [fecha("inicio"), fecha("finPrevisto"), fecha("finReal")];
  const hoy = hoyEnMadrid();
  // FT:70-82.
  if (inicio && inicio > hoy) campos.inicio = FUTURA;
  // OT:48-53.
  if (inicio === "" && finPrevisto) campos.inicio = "Ponga el inicio: ya hay fin previsto";
  // OT:42-47 y 54-59. Sin inicio ni fin real se puede quitar: vuelve a estar registrada.
  if (finPrevisto === "" && (inicio || finReal)) {
    campos.finPrevisto =
      antes?.finPrevisto && !finReal
        ? "Ponga otra fecha o quite también el inicio"
        : "Ponga el fin previsto";
  }
  if (finReal && finReal > hoy) campos.finReal = FUTURA;
  // OT:386-391.
  else if (finReal && inicio && finReal < inicio) {
    campos.finReal = "No puede ser anterior al inicio";
  }
  // OT:67-85: solo al terminarla. Una que ya estaba terminada sin documentos se puede seguir cambiando.
  if (finReal && !antes?.finReal && !guardada?.documentos && !evidencia) {
    campos.evidencia = "Adjunte la evidencia";
  }
  if (evidencia) {
    const { titulo, propuesto, fichero } = evidencia;
    // El propuesto solo se compara con los de su tarea: que otro se llame igual no impide terminarla.
    const otros = titulosDeNc(origen, nc, propuesto ? (guardada?.id ?? 0) : undefined);
    const malos = await comprobarDocumento(trx, otros, titulo, fichero);
    if (malos.titulo) campos.tituloEvidencia = malos.titulo;
    if (malos.fichero) campos.evidencia = malos.fichero;
  }
  // FT:49-53 y 62-64.
  if (antes?.finPrevisto && finPrevisto && finPrevisto !== antes.finPrevisto && !guardada?.motivo) {
    campos.motivo = "Escriba el motivo";
  }
  if (!data || Object.keys(campos).length > 0) return noValida(campos);
  // OT:151-153: vacío, el de su acción, también al editarla.
  const responsable = elegido?.valor ?? (data.responsable || accion.responsable);
  return { valores: { ...data, responsable } };
}

/** El mismo estado que se calcula al leerla (OT:200-205 y 258-259), con sus fechas ya guardadas. */
const guardarEstadoTarea = (trx: Transaction<Database>, { tareas }: Origen, id: number) =>
  sql`UPDATE ${tabla(tareas)} t SET estado = ${estadoTarea(hoyEnMadrid())}
    WHERE t.idaccionrealizada = ${id}`.execute(trx);

/** Lo que se anota de la evidencia, ya guardada; nada si no ha llegado ninguna. */
async function guardarEvidencia(
  trx: Transaction<Database>,
  nc: number,
  tarea: number,
  evidencia: Evidencia | undefined,
) {
  if (!evidencia) return [];
  const { titulo, fichero, guardar } = evidencia;
  return [(await guardar(trx, nc, { de: "idar", id: tarea }, titulo, fichero)).entrada];
}

/**
 * Guarda la replanificación (OR:107-215 y ReplanificacionesAuditoriaOperaciones.cls:93-138). El máximo es el del fin
 * previsto de todas las tareas de la NC.
 */
async function replanificar(
  trx: Transaction<Database>,
  { origen, guardaMaximos }: ClaseNc,
  nc: number,
  tarea: number,
  antes: string,
  despues: string,
  motivo: string,
): Promise<void> {
  const replanificaciones = tabla(origen.replanificaciones);
  if (!guardaMaximos) {
    await sql`
      INSERT INTO ${replanificaciones} (idnoconformidad, idaccionrealizada, fechareprogramacion,
        fechaprevistaalinicio, fechaprevistareplanificada, observaciones)
      VALUES (${nc}, ${tarea}, ${hoyEnMadrid()}, ${antes}, ${despues}, ${motivo})`.execute(trx);
    return;
  }
  await sql`
    INSERT INTO ${replanificaciones}
      (idnoconformidad, idaccionrealizada, fechareprogramacion, fechaprevistaalinicio,
        fechaprevistareplanificada, observaciones, maxglobalantesreplanificacion,
        maxglobaldespuesreplanificacion, esaumentomaxglobal)
    SELECT ${nc}::integer, ${tarea}::integer, ${hoyEnMadrid()}::date, m.antes, m.despues,
      ${motivo}::text, greatest(m.antes, m.otras), greatest(m.despues, m.otras),
      CASE WHEN greatest(m.despues, m.otras) > greatest(m.antes, m.otras) THEN -1 ELSE 0 END
    FROM (
      -- Sin otras tareas con fin previsto, «otras» es nula y greatest no la tiene en cuenta.
      SELECT ${antes}::timestamp AS antes, ${despues}::timestamp AS despues,
        max(t.fechafinprevista) AS otras
      FROM ${tabla(origen.acciones)} a
      JOIN ${tabla(origen.tareas)} t USING (idaccioncorrectiva)
      WHERE ${sql.ref(`a.${origen.clave}`)} = ${nc} AND t.idaccionrealizada <> ${tarea}
    ) m`.execute(trx);
}

const crear =
  (
    clase: ClaseNc,
    idAccion: number,
    peticion: Record<string, unknown>,
    responsables: PersonaElegible[],
    evidencia?: Evidencia,
  ): Cambio =>
  async (trx, nc) => {
    const { origen } = clase;
    const accion = await leerAccion(trx, idAccion, sql``, origen);
    if (accion?.idnoconformidad !== nc) return rechazo(404, NO_EXISTE);
    // Form_FormNCProyectoAcciones.cls:328 y Form_FormNCAuditoriaAcciones.cls:326.
    const faltan = await faltanDatos(trx, clase, nc, "tareas");
    if (faltan) return faltan;
    const suAccion = { id: idAccion, responsable: String(accion.responsable ?? "") };
    const comprobada = await comprobar(
      trx,
      clase,
      nc,
      suAccion,
      peticion,
      responsables,
      undefined,
      evidencia,
    );
    if ("cuerpo" in comprobada) return comprobada;
    const { tarea, inicio, finPrevisto, finReal, responsable, notas } = comprobada.valores;
    // OT:163-208; el número, ACProyecto.cls:79-112. El fin real solo puede venir con su evidencia.
    const { rows } = await sql<{ id: number }>`
      INSERT INTO ${tabla(origen.tareas)}
        (idaccioncorrectiva, naccion, accionrealizada, fechaaccionrealizada, fechainicio,
          fechafinprevista, fechafinreal, notas, responsable)
      VALUES (${idAccion}, (SELECT coalesce(max(naccion), 0) + 1
          FROM ${tabla(origen.tareas)} WHERE idaccioncorrectiva = ${idAccion}),
        ${tarea}, ${ahoraEnMadrid()}, ${inicio || null}, ${finPrevisto || null},
        ${finReal || null}, ${notas || null}, ${responsable || null})
      RETURNING idaccionrealizada AS id`.execute(trx);
    const id = rows[0]?.id;
    if (!id) throw new Error("No se ha creado la tarea");
    await guardarEstadoTarea(trx, origen, id);
    const creada = await leerTarea(trx, nc, id, sql``, origen);
    if (!creada) throw new Error("Falta la tarea recién guardada");
    const linea = clase.textoTarea(null, creada);
    const alta = { de: "idar", id, titulo: "Alta de Acción Realizada", linea } as const;
    return {
      accion: idAccion,
      entradas: [alta, ...(await guardarEvidencia(trx, nc, id, evidencia))],
      creada: { id, numero: Number(creada.naccion) },
    };
  };

const editar =
  (
    clase: ClaseNc,
    id: number,
    base: ValoresTarea,
    peticion: Record<string, unknown>,
    motivo: string,
    responsables: PersonaElegible[],
    evidencia?: Evidencia,
  ): Cambio =>
  async (trx, nc) => {
    const { origen } = clase;
    const antes = await leerTarea(trx, nc, id, sql`FOR UPDATE OF t`, origen);
    if (!antes) return rechazo(404, NO_EXISTE);
    const valores = valoresDe(antes);
    if (tareaDistinta(base, valores)) {
      const cuerpo: TareaCambiada = await conflicto(
        trx,
        id,
        { valores },
        "idar",
        undefined,
        origen.log,
      );
      return { estado: 409, cuerpo };
    }
    const accion = {
      id: Number(antes.idaccioncorrectiva),
      responsable: String(antes.responsableaccion ?? ""),
    };
    // Vaciar el responsable cuando ya es el de la acción lo deja como estaba.
    const vaciado =
      leido(peticion, "responsable") === "" && accion.responsable === valores.responsable;
    const igual = (c: CampoTarea) =>
      leido(peticion, c) === leido(valores, c) || (c === "responsable" && vaciado);
    if (CAMPOS.every(igual)) return rechazo(409, SIN_CAMBIOS);
    const { documentos } = antes;
    const guardada = { id, valores, documentos, motivo };
    const comprobada = await comprobar(
      trx,
      clase,
      nc,
      accion,
      peticion,
      responsables,
      guardada,
      evidencia,
    );
    if ("cuerpo" in comprobada) return comprobada;
    const { tarea, inicio, finPrevisto, finReal, responsable, notas } = comprobada.valores;
    // Antes que la tarea, como en el Access: sin la evidencia no se puede terminar.
    const adjunta = await guardarEvidencia(trx, nc, id, evidencia);
    // OT:228-261: al editarla, la fecha de la tarea pasa a ser la de su fin real, o ninguna. Un texto que no se ha
    // cambiado se queda como está, con los saltos y espacios que tuviera.
    await sql`UPDATE ${tabla(origen.tareas)}
      SET accionrealizada = ${igual("tarea") ? valores.tarea : tarea}, fechainicio = ${inicio || null},
        fechafinprevista = ${finPrevisto || null}, fechafinreal = ${finReal || null},
        fechaaccionrealizada = ${finReal || null},
        notas = ${(igual("notas") ? valores.notas : notas) || null},
        responsable = ${responsable || null}
      WHERE idaccionrealizada = ${id}`.execute(trx);
    await guardarEstadoTarea(trx, origen, id);
    const despues = await leerTarea(trx, nc, id, sql``, origen);
    if (!despues) throw new Error("Falta la tarea recién guardada");
    // OT:263: el Access no cambia esa fecha en la tarea que anota, así que su histórico no la nombra.
    const { fechaaccionrealizada } = antes;
    const linea = clase.textoTarea(antes, { ...despues, fechaaccionrealizada });
    const edicion = { de: "idar", id, titulo: "Edición de Acción Realizada", linea } as const;
    // OT:267-289: ponerlo por primera vez o quitarlo no es replanificar.
    if (!valores.finPrevisto || !finPrevisto || finPrevisto === valores.finPrevisto) {
      return { accion: accion.id, entradas: [...adjunta, edicion] };
    }
    await replanificar(trx, clase, nc, id, valores.finPrevisto, finPrevisto, motivo);
    const replanificacion = {
      de: "idar",
      id,
      titulo: "Alta de Replanificación",
      linea: textoHistorialReplanificacion({
        fechaprevistaalinicio: valores.finPrevisto,
        fechaprevistareplanificada: finPrevisto,
        observaciones: motivo,
      }),
    } as const;
    return { accion: accion.id, entradas: [...adjunta, edicion, replanificacion] };
  };

/** Lo que llega en una tarea: el JSON o, si es un formulario, el de su campo `datos`, con la evidencia. */
function leerCuerpo(cuerpo: unknown): {
  datos: unknown;
  titulo: string;
  propuesto: boolean;
  fichero?: File | undefined;
} {
  if (!(cuerpo instanceof FormData)) return { datos: cuerpo, titulo: "", propuesto: true };
  const fichero = ficheroDe(cuerpo, "evidencia");
  const { base } = partesDe(fichero?.name ?? "");
  const nombre = base.normalize("NFC").trim();
  const titulo = textoDe(cuerpo, "tituloEvidencia").trim() || nombre;
  const propuesto = titulo === nombre;
  try {
    return { datos: JSON.parse(textoDe(cuerpo, "datos")), titulo, propuesto, fichero };
  } catch {
    // Lo mismo que si no hubiera llegado.
    return { datos: undefined, titulo, propuesto, fichero };
  }
}

/** Como `rutasAcciones`. `rutas` no puede admitir ya formularios. `carpeta`, la de los documentos de esa clase. */
export function rutasTareas(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
  carpeta: Carpeta | undefined,
): void {
  const ruta = `${raiz}/:id/acciones/:accion/tareas`;
  const rutaTarea = `${raiz}/:id/tareas/:tarea`;
  const rutaEdicion = `${rutaTarea}/edicion`;
  if (!db) {
    rutas.post(ruta, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    rutas.put(rutaTarea, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    rutas.get(rutaEdicion, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    return;
  }

  aceptarFormularios(rutas, carpeta);
  /** Guarda la tarea y, si llega, su evidencia: todo o nada. */
  const guardar = async (
    { identidad, log }: FastifyRequest,
    id: number,
    { titulo, propuesto, fichero }: ReturnType<typeof leerCuerpo>,
    cambio: (responsables: PersonaElegible[], evidencia?: Evidencia) => Cambio,
    confirmado?: string,
  ): Promise<Respuesta> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const persona = firmante(identidad);
    const conEvidencia = async (evidencia?: Evidencia) => {
      const responsables = await clase.responsables(db);
      // También sin evidencia: mientras se guarda una tarea no cambia el nombre de su auditoría.
      const suyo = cambio(responsables, evidencia);
      return escribir(db, id, persona, suyo, clase, true, confirmado);
    };
    if (!fichero) return conEvidencia();
    return conFichero(carpeta, db, log, fichero, clase.documentos, (guardarDocumento) =>
      conEvidencia({ titulo, propuesto, fichero, guardar: guardarDocumento }),
    );
  };

  rutas.get(rutaEdicion, async ({ params }, reply): Promise<EdicionTarea> => {
    const ids = z.object({ id: idSchema, tarea: idSchema }).safeParse(params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const tarea = await leerTarea(db, ids.data.id, ids.data.tarea, sql``, clase.origen);
    if (!tarea) return reply.code(404).send({ error: NO_EXISTE });
    return edicionDe(tarea);
  });

  rutas.post(ruta, async (request, reply) => {
    const ids = z.object({ id: idSchema, accion: idSchema }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const recibido = leerCuerpo(request.body);
    // Lo que no es un objeto es un alta vacía.
    const peticion = z.looseObject({}).catch({}).parse(recibido.datos);
    const { estado, cuerpo } = await guardar(
      request,
      ids.data.id,
      recibido,
      (responsables, evidencia) => crear(clase, ids.data.accion, peticion, responsables, evidencia),
      confirmadoEn(request.headers),
    );
    return reply.code(estado).send(cuerpo);
  });

  rutas.put(rutaTarea, async (request, reply) => {
    const ids = z.object({ id: idSchema, tarea: idSchema }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const recibido = leerCuerpo(request.body);
    const peticion = edicionTareaSchema.safeParse(recibido.datos);
    if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
    const { base, valores, motivo } = peticion.data;
    const { estado, cuerpo } = await guardar(
      request,
      ids.data.id,
      recibido,
      (responsables, evidencia) =>
        editar(clase, ids.data.tarea, base, valores, motivo, responsables, evidencia),
    );
    return reply.code(estado).send(cuerpo);
  });
}

export function registrarTareasProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  carpeta?: Carpeta,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });
    rutasTareas(rutas, db, "/api/nc-proyecto", NC_PROYECTO, carpeta);
  });
}
