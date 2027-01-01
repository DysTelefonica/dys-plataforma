import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  COLUMNAS,
  type Cobertura,
  type Columna,
  codigoTarea,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  type ResumenTarea,
  type TipoMovimiento,
  type TipoVinculo,
  urlVinculo,
  type Vinculo,
} from "../shared/tablero.js";
import type { Aplicacion } from "./config.js";
import type { Database } from "./db.js";
import { type Accion, type Actor, esAutor, puedeEditar, puedeEnviarFicha } from "./reglas.js";
import type { LeerVersion } from "./version.js";

/** Un rechazo previsto: se responde con su estado y mensaje, sin cambiar nada. */
export class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 403 | 404 | 409 | 413 | 415 | 422 | 502 | 503,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

/** Declara que una ruta admite a un cliente máquina. La que no lo declara queda cerrada para ellos (`maquinas.ts`). */
export const ABIERTA_A_MAQUINAS = { config: { maquina: true } } as const;

export const NO_EXISTE = "La tarea no existe.";
/** Cuerpo por encima del límite de su tipo: no dice cuál es ni qué trae. */
export const CUERPO_GRANDE = "La petición es demasiado grande.";

export type Trx = Transaction<Database>;

/** Lo que las rutas del tablero comparten. */
export type Tablero = {
  app: FastifyInstance;
  db: Kysely<Database>;
  aplicaciones: readonly Aplicacion[];
  ahora: () => Date;
  leerVersion: LeerVersion;
  /** Sin él, las rutas de pantallazos responden 503. */
  almacen: PuertoAlmacenAnexos | undefined;
};

declare module "fastify" {
  interface FastifyRequest {
    /** Quien pide, con su papel; lo fija el hook de las rutas del tablero. */
    actor: Actor | null;
  }
}

export function actorDe(request: FastifyRequest): Actor {
  if (!request.actor) throw new Error("Falta el actor: el hook del tablero debe ir antes");
  return request.actor;
}

/** Cuerpo o consulta no válidos: el mensaje nombra los campos, nunca cita su valor. */
export function parsear<T extends z.ZodType>(esquema: T, valor: unknown): z.infer<T> {
  const resultado = esquema.safeParse(valor);
  if (!resultado.success) {
    const campos = [...new Set(resultado.error.issues.map((i) => i.path.join(".") || "cuerpo"))];
    const noExiste = resultado.error.issues.find((i) => i.message === "La aplicación no existe.");
    throw new Rechazo(400, noExiste?.message ?? `Petición no válida: ${campos.join(", ")}.`);
  }
  return resultado.data;
}

export function exigir(actor: Actor, accion: Accion, clave: string): void {
  if (!actor.puede(accion, clave)) throw new Rechazo(403, "No tienes permiso para hacer esto.");
}

export const SOLO_AUTORIA =
  "Solo puede aprobarla o rechazarla quien la propuso o la administración general.";

/** La ficha: tras `exigir` (el permiso de siempre), solo quien propuso la tarea o la administración general. */
export function exigirFicha(actor: Actor, tarea: Pick<FilaTarea, "aplicacion" | "autor_id">): void {
  if (!puedeEnviarFicha(actor, tarea.aplicacion, tarea.autor_id)) {
    throw new Rechazo(403, SOLO_AUTORIA);
  }
}

export const SOLO_EDICION = "Solo puede editarla quien la propuso o la administración general.";

/** Editar: tras `exigir`, quien no la propuso ni administra, 403; y si ya no se puede por la columna, 409 que lo explica. */
export function exigirEdicion(
  actor: Actor,
  tarea: Pick<FilaTarea, "aplicacion" | "autor_id" | "columna">,
): void {
  if (puedeEditar(actor, tarea.aplicacion, tarea.autor_id, tarea.columna)) return;
  if (!actor.adminGeneral && !esAutor(actor, tarea.autor_id)) throw new Rechazo(403, SOLO_EDICION);
  const donde = `«${ETIQUETA_COLUMNA[tarea.columna]}»`;
  throw new Rechazo(
    409,
    actor.adminGeneral
      ? `La tarea está en ${donde}: ya no se puede editar.`
      : `La tarea ya está en ${donde}: ya no se puede editar, pero puede añadir un comentario.`,
  );
}

/**
 * Un cliente máquina no puede hacer `accion` sea cual sea la tarea: 403 ya, sin mirar si la tarea existe, para que
 * el 403 no sirva para averiguar qué ids hay. Para una persona no hace nada: su 404 o 403 depende de la tarea.
 */
export function exigirGlobal(actor: Actor, accion: Accion): void {
  if (actor.esMaquina && !actor.puedeEnAlguna(accion)) {
    throw new Rechazo(403, "No tienes permiso para hacer esto.");
  }
}

export type FilaTarea = {
  id: number;
  aplicacion: string;
  autor_id: string | null;
  columna: Columna;
  fecha_prevista: string | null;
  fecha_realizacion: string | null;
};

/**
 * La tarea, si existe y la persona la puede ver; si no, 404 (no se distingue «no existe» de «es de otra
 * aplicación»). Con `bloquear` toma el bloqueo de fila de la transacción.
 */
export async function cargarTarea(
  db: Kysely<Database> | Trx,
  actor: Actor,
  id: number,
  bloquear = false,
): Promise<FilaTarea> {
  let consulta = db
    .selectFrom("desarrollo.tareas")
    .select([
      "id",
      "aplicacion",
      "autor_id",
      "columna",
      sql<string | null>`fecha_prevista::text`.as("fecha_prevista"),
      sql<string | null>`fecha_realizacion::text`.as("fecha_realizacion"),
    ])
    .where("id", "=", id);
  if (bloquear) consulta = consulta.forUpdate();
  const fila = await consulta.executeTakeFirst();
  if (!fila || !actor.alcanza(fila.aplicacion)) throw new Rechazo(404, NO_EXISTE);
  return fila;
}

export async function rondaActual(trx: Kysely<Database> | Trx, tareaId: number) {
  return trx
    .selectFrom("desarrollo.rondas")
    .selectAll()
    .where("tarea_id", "=", tareaId)
    .orderBy("numero", "desc")
    .limit(1)
    .executeTakeFirst();
}

/** La ronda sigue abierta si no tiene ficha y no se cerró al sacar la tarea de desarrollo o prueba con un salto. */
export const rondaAbierta = (
  r: { ficha_resultado: string | null; cerrada_en: Date | null } | undefined,
): boolean => r !== undefined && r.ficha_resultado === null && r.cerrada_en === null;

export type Movimiento = {
  tipo: TipoMovimiento;
  de?: Columna;
  a?: Columna;
  ronda?: number;
  texto?: string;
};

export function anotar(trx: Trx, tareaId: number, actor: Actor, momento: Date, m: Movimiento) {
  return trx
    .insertInto("desarrollo.movimientos")
    .values({
      tarea_id: tareaId,
      momento,
      autor: actor.nombre,
      actor: actor.actorReal?.nombre ?? null,
      token_id: actor.asistente?.id ?? null,
      token_nombre: actor.asistente?.nombre ?? null,
      tipo: m.tipo,
      de: m.de ?? null,
      a: m.a ?? null,
      ronda: m.ronda ?? null,
      texto: m.texto ?? "",
    })
    .execute();
}

export const tocar = (trx: Trx, id: number, momento: Date, cambios: object = {}) =>
  trx
    .updateTable("desarrollo.tareas")
    .set({ ...cambios, actualizada_en: momento })
    .where("id", "=", id)
    .execute();

/** Cuántos vínculos de ese tipo tiene la ronda en curso de la tarea `t`. */
const vinculosDeRondaActual = (tipo: TipoVinculo) =>
  sql<number>`(select count(*)::int from desarrollo.vinculos v
    where v.tarea_id = t.id and v.tipo = ${tipo}
      and v.ronda = (select max(r.numero) from desarrollo.rondas r where r.tarea_id = t.id))`;

const resumenes = (db: Kysely<Database> | Trx) =>
  db
    .selectFrom("desarrollo.tareas as t")
    .select((eb) => [
      "t.id",
      "t.aplicacion",
      "t.titulo",
      "t.autor",
      "t.autor_id",
      "t.solicitantes",
      "t.resolutores",
      "t.pantalla",
      "t.columna",
      sql<string | null>`t.fecha_prevista::text`.as("fecha_prevista"),
      sql<string | null>`t.fecha_realizacion::text`.as("fecha_realizacion"),
      "t.creada_en",
      "t.actualizada_en",
      eb
        .selectFrom("desarrollo.rondas as r")
        .select(sql<number | null>`max(r.numero)`.as("n"))
        .whereRef("r.tarea_id", "=", "t.id")
        .as("ronda"),
      eb
        .selectFrom("desarrollo.rondas as r")
        .select("r.ficha_mal")
        .whereRef("r.tarea_id", "=", "t.id")
        .where("r.ficha_resultado", "=", "rechazada")
        .orderBy("r.numero", "desc")
        .limit(1)
        .as("ultimo_motivo"),
      eb
        .selectFrom("desarrollo.rondas as r")
        .select("r.ficha_resultado")
        .whereRef("r.tarea_id", "=", "t.id")
        .orderBy("r.numero", "desc")
        .limit(1)
        .as("ultima_ficha"),
      vinculosDeRondaActual("issue").as("num_issues"),
      vinculosDeRondaActual("pr").as("num_prs"),
      eb
        .selectFrom("desarrollo.pantallazos as p")
        .select(sql<number>`count(*)::int`.as("n"))
        .whereRef("p.tarea_id", "=", "t.id")
        .where("p.retirado_en", "is", null)
        .as("num_pantallazos"),
      eb
        .selectFrom("desarrollo.movimientos as m")
        .select(sql<number>`count(*)::int`.as("n"))
        .whereRef("m.tarea_id", "=", "t.id")
        .where("m.tipo", "=", "comentario")
        .as("num_comentarios"),
    ]);

type FilaResumen = Awaited<ReturnType<ReturnType<typeof resumenes>["execute"]>>[number];

const resumenDe = (
  f: FilaResumen,
  aplicaciones: readonly Aplicacion[],
  actor: Actor,
): ResumenTarea => ({
  id: f.id,
  codigo: codigoTarea(f.id),
  aplicacion: f.aplicacion,
  aplicacionActiva: aplicaciones.some((a) => a.clave === f.aplicacion),
  titulo: f.titulo,
  autor: f.autor,
  esMia: esAutor(actor, f.autor_id),
  autorConocido: f.autor_id !== null,
  solicitantes: f.solicitantes,
  resolutores: f.resolutores,
  pantalla: f.pantalla,
  columna: f.columna,
  fechaPrevista: f.fecha_prevista,
  fechaRealizacion: f.fecha_realizacion,
  ronda: f.ronda === null ? null : Number(f.ronda),
  ultimoMotivoRechazo: f.ultimo_motivo,
  aprobadaSinFicha: f.columna === "aprobada" && f.ultima_ficha !== "aprobada",
  numIssues: Number(f.num_issues),
  numPrs: Number(f.num_prs),
  numPantallazos: Number(f.num_pantallazos),
  numComentarios: Number(f.num_comentarios),
  creadaEn: f.creada_en.toISOString(),
  actualizadaEn: f.actualizada_en.toISOString(),
});

/** Las tareas que `actor` puede ver, por columnas del tablero y, dentro de cada una, las más recientes primero. */
export async function listar(
  t: Tablero,
  actor: Actor,
  filtro: {
    aplicacion?: string;
    columnas?: readonly Columna[];
    sinPr?: boolean;
    solicitante?: string;
    resolutor?: string;
  },
): Promise<ResumenTarea[]> {
  let consulta = resumenes(t.db);
  if (filtro.aplicacion) consulta = consulta.where("t.aplicacion", "=", filtro.aplicacion);
  if (filtro.sinPr) {
    consulta = consulta.where("t.columna", "=", "desarrollo").where(
      sql<boolean>`not exists (select 1 from desarrollo.vinculos v
        where v.tarea_id = t.id and v.tipo = 'pr'
          and v.ronda = (select max(r.numero) from desarrollo.rondas r where r.tarea_id = t.id))`,
    );
  }
  if (filtro.columnas) consulta = consulta.where("t.columna", "in", [...filtro.columnas]);
  const filas = await consulta
    .orderBy(sql`array_position(${sql.val([...COLUMNAS])}::text[], t.columna)`)
    .orderBy("t.actualizada_en", "desc")
    .orderBy("t.id", "desc")
    .execute();
  // Misma comparación que la que impide repetir un nombre: sin distinguir mayúsculas.
  const minuscula = (n: string) => n.toLocaleLowerCase("es");
  const tiene = (nombres: readonly string[], buscado: string | undefined) =>
    buscado === undefined || nombres.some((n) => minuscula(n) === minuscula(buscado));
  return filas
    .filter((f) => actor.puede("ver", f.aplicacion))
    .filter(
      (f) => tiene(f.solicitantes, filtro.solicitante) && tiene(f.resolutores, filtro.resolutor),
    )
    .map((f) => resumenDe(f, t.aplicaciones, actor));
}

type FilaVinculo = {
  id: number;
  tipo: TipoVinculo;
  repositorio: string;
  numero: number;
  autor: string;
  creado_en: Date;
  motivo_tarde: string | null;
  commit: string | null;
  fecha_union: Date | null;
};

const vinculoDe = (v: FilaVinculo): Vinculo => ({
  id: v.id,
  tipo: v.tipo,
  repositorio: v.repositorio,
  numero: v.numero,
  url: urlVinculo(v.tipo, v.repositorio, v.numero),
  autor: v.autor,
  creadoEn: v.creado_en.toISOString(),
  motivoTarde: v.motivo_tarde,
  commit: v.commit,
  fechaUnion: v.fecha_union?.toISOString() ?? null,
});

/**
 * Del código a la tarea: las tareas y rondas que cubre una issue o PR, solo entre las que `actor` puede
 * ver (el resto, como si no existieran).
 */
export async function buscarCobertura(
  t: Tablero,
  actor: Actor,
  filtro: { repositorio: string; numero: number; tipo: TipoVinculo },
): Promise<Cobertura[]> {
  const vinculos = await t.db
    .selectFrom("desarrollo.vinculos")
    .selectAll()
    .where("repositorio", "=", filtro.repositorio)
    .where("numero", "=", filtro.numero)
    .where("tipo", "=", filtro.tipo)
    .orderBy("id")
    .execute();
  if (vinculos.length === 0) return [];
  const filas = await resumenes(t.db)
    .where("t.id", "in", [...new Set(vinculos.map((v) => v.tarea_id))])
    .execute();
  const tareas = new Map(
    filas
      .filter((f) => actor.puede("ver", f.aplicacion))
      .map((f) => [f.id, resumenDe(f, t.aplicaciones, actor)]),
  );
  return vinculos.flatMap((v) => {
    const tarea = tareas.get(v.tarea_id);
    return tarea ? [{ ...vinculoDe(v), ronda: v.ronda, tarea }] : [];
  });
}

export async function detalleDe(
  t: Tablero,
  db: Kysely<Database> | Trx,
  id: number,
  actor: Actor,
): Promise<DetalleTarea> {
  const [fila, descripcion, rondas, vinculos, movimientos, pantallazos] = await Promise.all([
    resumenes(db).where("t.id", "=", id).executeTakeFirst(),
    db
      .selectFrom("desarrollo.tareas")
      .select("descripcion")
      .where("id", "=", id)
      .executeTakeFirst(),
    db
      .selectFrom("desarrollo.rondas")
      .selectAll()
      .where("tarea_id", "=", id)
      .orderBy("numero")
      .execute(),
    db
      .selectFrom("desarrollo.vinculos")
      .selectAll()
      .where("tarea_id", "=", id)
      .orderBy("id")
      .execute(),
    db
      .selectFrom("desarrollo.movimientos")
      .selectAll()
      .where("tarea_id", "=", id)
      .orderBy("momento")
      .orderBy("id")
      .execute(),
    db
      .selectFrom("desarrollo.pantallazos")
      .select(["id", "ronda", "tipo", "bytes", "autor", "subido_en", "retirado_en"])
      .where("tarea_id", "=", id)
      .orderBy("id")
      .execute(),
  ]);
  if (!fila || !descripcion) throw new Rechazo(404, NO_EXISTE);
  return {
    ...resumenDe(fila, t.aplicaciones, actor),
    descripcion: descripcion.descripcion,
    rondas: rondas.map((r) => ({
      numero: r.numero,
      issues: vinculos.filter((v) => v.ronda === r.numero && v.tipo === "issue").map(vinculoDe),
      prs: vinculos.filter((v) => v.ronda === r.numero && v.tipo === "pr").map(vinculoDe),
      version: r.version_desplegada,
      ficha:
        r.ficha_resultado && r.ficha_en
          ? {
              resultado: r.ficha_resultado,
              probado: r.ficha_probado ?? "",
              mal: r.ficha_mal ?? "",
              version: r.ficha_version,
              versionCambiada:
                r.ficha_version === null ? null : r.ficha_version !== r.version_desplegada,
              autor: r.ficha_autor ?? "",
              enviadaEn: r.ficha_en.toISOString(),
            }
          : null,
      cerrada:
        r.cerrada_en && r.cerrada_motivo !== null
          ? { en: r.cerrada_en.toISOString(), motivo: r.cerrada_motivo }
          : null,
    })),
    movimientos: movimientos.map((m) => ({
      id: m.id,
      momento: m.momento.toISOString(),
      autor: m.autor,
      actor: m.actor,
      // Solo el nombre: el número del token es para el registro, no para quien mira el historial.
      ...(m.token_nombre !== null && { asistente: m.token_nombre }),
      tipo: m.tipo,
      de: m.de,
      a: m.a,
      ronda: m.ronda,
      texto: m.texto,
    })),
    pantallazos: pantallazos.map((p) => ({
      id: p.id,
      ronda: p.ronda,
      tipo: p.tipo,
      bytes: p.bytes,
      autor: p.autor,
      subidoEn: p.subido_en.toISOString(),
      retiradoEn: p.retirado_en?.toISOString() ?? null,
    })),
  };
}

/**
 * Una escritura sobre una tarea existente: bloqueo de su fila, cambio, y detalle; todo en una transacción.
 * Si la aplicación ya no está en la configuración, la tarea solo se lee. La auditoría (sin textos de
 * usuario) se escribe cuando la transacción ha confirmado.
 */
export async function escribir(
  t: Tablero,
  request: FastifyRequest,
  id: number,
  accion: string,
  cambio: (
    trx: Trx,
    tarea: FilaTarea,
    momento: Date,
  ) => Promise<Record<string, string | number | boolean>>,
): Promise<DetalleTarea> {
  const actor = actorDe(request);
  const { detalleTrx, datos, tarea } = await t.db.transaction().execute(async (trx) => {
    const tarea = await cargarTarea(trx, actor, id, true);
    if (!t.aplicaciones.some((a) => a.clave === tarea.aplicacion)) {
      throw new Rechazo(409, "La aplicación ya no está configurada: la tarea solo se puede leer.");
    }
    const datos = await cambio(trx, tarea, t.ahora());
    return { detalleTrx: await detalleDe(t, trx, id, actor), datos, tarea };
  });
  auditar(t, actor, accion, id, { aplicacion: tarea.aplicacion, ...datos });
  return detalleTrx;
}

/**
 * Auditoría sin textos de usuario: solo identificadores, claves y columnas. Con suplantación, las dos personas; con el
 * pase de un token, su número como `asistente_id` (nunca su nombre ni sus ámbitos; el registro oculta toda clave que
 * se llame «token»).
 */
export function auditar(
  t: Tablero,
  actor: Actor,
  accion: string,
  id: number,
  datos: Record<string, string | number | boolean>,
): void {
  t.app.observability.audit({
    action: accion,
    outcome: "success",
    resource: { type: "tarea", id: String(id) },
    message: "Tarea cambiada",
    details: {
      sujeto_id: actor.id,
      ...(actor.actorReal && { actor_id: actor.actorReal.id }),
      ...(actor.asistente && { asistente_id: actor.asistente.id }),
      ...datos,
    },
  });
}
