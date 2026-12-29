import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { sql } from "kysely";
import { z } from "zod";
import type {
  ConfirmacionCreada,
  ConfirmacionRechazada,
  DetalleConfirmacion,
  ListaConfirmaciones,
  OrdenConfirmacion,
} from "../shared/confirmaciones.js";
import {
  type Columna,
  codigoTarea,
  columnaSchema,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  fichaSchema,
  type Recolocada,
  type ResultadoFicha,
  recolocarSchema,
  resultadoFichaSchema,
  retirarPantallazoSchema,
} from "../shared/tablero.js";
import type { Identidad, TokenIdentidad } from "./identidad.js";
import { type Actor, actorDePersona } from "./reglas.js";
import {
  actorDe,
  auditar,
  cargarTarea,
  detalleDe,
  exigir,
  exigirFicha,
  type FilaTarea,
  Rechazo,
  type Tablero,
  type Trx,
} from "./tablero.js";

/*
 * Confirmaciones pendientes de operaciones delicadas pedidas con un token personal: aprobar o rechazar con ficha,
 * recolocar a «Aprobadas» o «Rechazadas» y retirar un pantallazo. El token nunca las ejecuta: las deja pendientes
 * durante 30 minutos con un resumen redactado por el servidor (nunca copiado del cliente), y solo la persona desde su
 * sesión web, en nombre propio, puede confirmarlas o rechazarlas.
 */

export const RUTA_CONFIRMACIONES = "/api/confirmaciones";
export const RUTA_CONFIRMACION = "/api/confirmaciones/:id";
export const RUTA_CONFIRMAR = "/api/confirmaciones/:id/confirmar";
export const RUTA_RECHAZAR = "/api/confirmaciones/:id/rechazar";

const RUTAS_CONFIRMACION: ReadonlySet<string> = new Set([
  RUTA_CONFIRMACIONES,
  RUTA_CONFIRMACION,
  RUTA_CONFIRMAR,
  RUTA_RECHAZAR,
]);

export const esRutaConfirmacion = (url: string | undefined): boolean =>
  url !== undefined && RUTAS_CONFIRMACION.has(url);

export const SIN_CONFIRMACIONES_SUPLANTANDO =
  "Las confirmaciones no se pueden consultar ni resolver durante una suplantación.";

const CADUCA_MS = 30 * 60_000;
const MENSAJE_PENDIENTE = "Esta operación requiere su confirmación en la Lanzadera.";
const NO_CONFIRMACION = "La confirmación no existe.";
const SOLO_SESION_PROPIA =
  "Esta operación solo se puede hacer desde su sesión web, en nombre propio.";
const YA_RESUELTA = "Esta confirmación ya se ha resuelto.";
const CADUCADA = "Esta confirmación ha caducado.";
const APP_NO_CONFIGURADA = "La aplicación ya no está configurada: la tarea solo se puede leer.";

const SOLO_PERSONAS = { config: { maquina: false } } as const;

export type DatosRecolocarResolucion = {
  de: Columna;
  a: ResultadoFicha;
  motivo?: string;
};

export type DatosEnviarFicha = {
  ronda: number;
  resultado: ResultadoFicha;
  probado: string;
  mal?: string;
};

export type DatosRetirarPantallazo = {
  pantallazoId: number;
  motivo: string;
};

export type SolicitudConfirmacion =
  | { orden: "recolocar-a-resolucion"; datos: DatosRecolocarResolucion }
  | { orden: "enviar-ficha"; datos: DatosEnviarFicha }
  | { orden: "retirar-pantallazo"; datos: DatosRetirarPantallazo };

const datosRecolocarConfirmacionSchema = z.strictObject({
  de: columnaSchema,
  a: resultadoFichaSchema,
  motivo: recolocarSchema.shape.motivo,
});

const datosRetirarPantallazoConfirmacionSchema = z.strictObject({
  pantallazoId: z.number().int().positive(),
  motivo: retirarPantallazoSchema.shape.motivo,
});

type ResultadoAuditoria = Record<string, string | number | boolean>;

export type EjecutoresConfirmacion = {
  aplicarRecolocar: (
    trx: Trx,
    id: number,
    actor: Actor,
    tarea: FilaTarea,
    cuerpo: DatosRecolocarResolucion,
    momento: Date,
    direccion: string | undefined,
    version: string | null,
  ) => Promise<{ avisos: string[]; auditoria: ResultadoAuditoria }>;
  aplicarFicha: (
    trx: Trx,
    id: number,
    actor: Actor,
    tarea: FilaTarea,
    cuerpo: DatosEnviarFicha,
    momento: Date,
    version: string | null,
  ) => Promise<ResultadoAuditoria>;
  aplicarRetirarPantallazo: (
    t: Tablero,
    trx: Trx,
    id: number,
    pid: number,
    actor: Actor,
    motivo: string,
    momento: Date,
    alBorrar: () => void,
  ) => Promise<ResultadoAuditoria>;
};

const idConfirmacionDe = (request: FastifyRequest): number | undefined => {
  const id = (request.params as { id?: string }).id ?? "";
  return /^\d{1,9}$/.test(id) ? Number(id) : undefined;
};

/**
 * Texto redactado por el servidor a partir del código y título de la tarea en base de datos, la acción exacta y el
 * nombre del token en el pase verificado. Nunca incluye campos libres enviados por el cliente (`motivo`, `probado`, `mal`).
 */
export function textoDeConfirmacion(
  tareaId: number,
  titulo: string,
  tokenNombre: string,
  solicitud: SolicitudConfirmacion,
): string {
  const codigo = codigoTarea(tareaId);
  const tituloLimpio = titulo.replace(/[\r\n]+/g, " ").trim();
  const asistente = `mediante su asistente «${tokenNombre}»`;
  switch (solicitud.orden) {
    case "recolocar-a-resolucion":
      return `Mover la tarea ${codigo} («${tituloLimpio}») de «${ETIQUETA_COLUMNA[solicitud.datos.de]}» a «${ETIQUETA_COLUMNA[solicitud.datos.a]}» sin ficha de prueba, ${asistente}.`;
    case "enviar-ficha": {
      const verbo = solicitud.datos.resultado === "aprobada" ? "Aprobar" : "Rechazar";
      return `${verbo} la tarea ${codigo} («${tituloLimpio}») en la ronda ${solicitud.datos.ronda} con ficha de prueba, ${asistente}.`;
    }
    case "retirar-pantallazo":
      return `Retirar el pantallazo #${solicitud.datos.pantallazoId} de la tarea ${codigo} («${tituloLimpio}»), ${asistente}.`;
  }
}

function auditarConfirmacion(
  app: FastifyInstance,
  accion: string,
  datos: {
    usuarioId: string;
    tokenId: number;
    orden: OrdenConfirmacion;
    tareaId: number;
    confirmacionId: number;
  },
): void {
  app.observability.audit({
    action: accion,
    outcome: "success",
    resource: { type: "tarea", id: String(datos.tareaId) },
    message: "Confirmación actualizada",
    details: {
      sujeto_id: datos.usuarioId,
      asistente_id: datos.tokenId,
      orden: datos.orden,
      confirmacion_id: datos.confirmacionId,
    },
  });
}

/**
 * Guarda (o reutiliza si ya existe idéntica y vigente) una confirmación pendiente para una operación delicada pedida con
 * un token personal, tras verificar permisos y precondiciones con la tarea bloqueada, y responde 202.
 */
export async function crearConfirmacion(
  t: Tablero,
  request: FastifyRequest,
  reply: FastifyReply,
  tareaId: number,
  token: TokenIdentidad,
  solicitud: SolicitudConfirmacion,
  comprobarPrecondiciones: (trx: Trx, tarea: FilaTarea) => Promise<void>,
): Promise<ConfirmacionCreada> {
  const actor = actorDe(request);
  const datosJson = JSON.stringify(solicitud.datos);
  const { creada, fila } = await t.db.transaction().execute(async (trx) => {
    const tarea = await cargarTarea(trx, actor, tareaId, true);
    if (!t.aplicaciones.some((a) => a.clave === tarea.aplicacion)) {
      throw new Rechazo(409, APP_NO_CONFIGURADA);
    }
    await comprobarPrecondiciones(trx, tarea);

    const momento = t.ahora();
    const existente = await trx
      .selectFrom("desarrollo.confirmaciones_pendientes")
      .select(["id", "estado", "texto", "caduca_en"])
      .where("usuario_id", "=", actor.id)
      .where("token_id", "=", token.id)
      .where("orden", "=", solicitud.orden)
      .where("tarea_id", "=", tareaId)
      .where("estado", "=", "pendiente")
      .where("caduca_en", ">", momento)
      .where(sql<boolean>`datos = ${datosJson}::jsonb`)
      .orderBy("id", "asc")
      .limit(1)
      .executeTakeFirst();
    if (existente) return { creada: false, fila: existente };

    const { titulo } = await trx
      .selectFrom("desarrollo.tareas")
      .select("titulo")
      .where("id", "=", tareaId)
      .executeTakeFirstOrThrow();
    const texto = textoDeConfirmacion(tareaId, titulo, token.nombre, solicitud);
    const caducaEn = new Date(momento.getTime() + CADUCA_MS);
    const nueva = await trx
      .insertInto("desarrollo.confirmaciones_pendientes")
      .values({
        usuario_id: actor.id,
        token_id: token.id,
        token_nombre: token.nombre,
        orden: solicitud.orden,
        tarea_id: tareaId,
        datos: datosJson,
        texto,
        estado: "pendiente",
        creado_en: momento,
        caduca_en: caducaEn,
        resuelto_en: null,
      })
      .returning(["id", "estado", "texto", "caduca_en"])
      .executeTakeFirstOrThrow();
    return { creada: true, fila: nueva };
  });

  if (creada) {
    auditarConfirmacion(t.app, "confirmacion.pendiente", {
      usuarioId: actor.id,
      tokenId: token.id,
      orden: solicitud.orden,
      tareaId,
      confirmacionId: fila.id,
    });
  }
  const cuerpo: ConfirmacionCreada = {
    codigo: "confirmacion_pendiente",
    error: MENSAJE_PENDIENTE,
    confirmacion: {
      id: fila.id,
      estado: "pendiente",
      texto: fila.texto,
      caducaEn: fila.caduca_en.toISOString(),
    },
  };
  return reply.header("cache-control", "no-store").code(202).send(cuerpo);
}

/** Exige sesión web de la persona en nombre propio (sin máquina, sin token y sin suplantación). */
function sesionPropia(request: FastifyRequest, reply: FastifyReply): Identidad | undefined {
  const identidad = request.identidad;
  if (!identidad || request.maquina || identidad.token) {
    reply.header("cache-control", "no-store").code(403).send({ error: SOLO_SESION_PROPIA });
    return undefined;
  }
  if (identidad.suplantacion) {
    reply
      .header("cache-control", "no-store")
      .code(403)
      .send({ error: SIN_CONFIRMACIONES_SUPLANTANDO });
    return undefined;
  }
  return identidad;
}

/** Registra las rutas de consulta y resolución de confirmaciones pendientes. */
export function registrarConfirmaciones(t: Tablero, ejecutores: EjecutoresConfirmacion): void {
  const { app } = t;

  app.get(RUTA_CONFIRMACIONES, SOLO_PERSONAS, async (request, reply) => {
    const identidad = sesionPropia(request, reply);
    if (!identidad) return;
    const momento = t.ahora();
    const filas = await t.db
      .selectFrom("desarrollo.confirmaciones_pendientes")
      .select(["id", "tarea_id", "texto", "creado_en", "caduca_en"])
      .where("usuario_id", "=", identidad.usuarioId)
      .where("estado", "=", "pendiente")
      .where("caduca_en", ">", momento)
      .orderBy("creado_en", "desc")
      .orderBy("id", "desc")
      .execute();
    const respuesta: ListaConfirmaciones = {
      confirmaciones: filas.map((f) => ({
        id: f.id,
        aplicacion: "tablero",
        tareaId: f.tarea_id,
        texto: f.texto,
        creadoEn: f.creado_en.toISOString(),
        caducaEn: f.caduca_en.toISOString(),
      })),
    };
    return reply.header("cache-control", "no-store").send(respuesta);
  });

  app.get(RUTA_CONFIRMACION, SOLO_PERSONAS, async (request, reply) => {
    const identidad = request.identidad;
    if (!identidad || request.maquina) {
      return reply
        .header("cache-control", "no-store")
        .code(403)
        .send({ error: SOLO_SESION_PROPIA });
    }
    if (identidad.suplantacion) {
      return reply
        .header("cache-control", "no-store")
        .code(403)
        .send({ error: SIN_CONFIRMACIONES_SUPLANTANDO });
    }
    const id = idConfirmacionDe(request);
    if (id === undefined) {
      return reply.header("cache-control", "no-store").code(404).send({ error: NO_CONFIRMACION });
    }
    const fila = await t.db
      .selectFrom("desarrollo.confirmaciones_pendientes")
      .select(["id", "estado", "texto", "caduca_en", "resuelto_en"])
      .where("id", "=", id)
      .where("usuario_id", "=", identidad.usuarioId)
      .executeTakeFirst();
    if (!fila) {
      return reply.header("cache-control", "no-store").code(404).send({ error: NO_CONFIRMACION });
    }
    const momento = t.ahora();
    const estado =
      fila.estado === "pendiente" && fila.caduca_en.getTime() <= momento.getTime()
        ? "caducada"
        : fila.estado;
    const respuesta: DetalleConfirmacion = {
      id: fila.id,
      estado,
      texto: fila.texto,
      caducaEn: fila.caduca_en.toISOString(),
      resueltoEn: fila.resuelto_en?.toISOString() ?? null,
    };
    return reply.header("cache-control", "no-store").send(respuesta);
  });

  app.post(RUTA_RECHAZAR, SOLO_PERSONAS, async (request, reply) => {
    const identidad = sesionPropia(request, reply);
    if (!identidad) return;
    reply.header("cache-control", "no-store");
    const id = idConfirmacionDe(request);
    if (id === undefined) return reply.code(404).send({ error: NO_CONFIRMACION });

    const resultado = await t.db.transaction().execute(async (trx) => {
      const fila = await trx
        .selectFrom("desarrollo.confirmaciones_pendientes")
        .selectAll()
        .where("id", "=", id)
        .where("usuario_id", "=", identidad.usuarioId)
        .forUpdate()
        .executeTakeFirst();
      if (!fila) return { tipo: "no_existe" as const };
      if (fila.estado !== "pendiente") return { tipo: "resuelta" as const };
      const momento = t.ahora();
      if (fila.caduca_en.getTime() <= momento.getTime()) {
        await trx
          .updateTable("desarrollo.confirmaciones_pendientes")
          .set({ estado: "caducada", resuelto_en: momento })
          .where("id", "=", fila.id)
          .execute();
        return { tipo: "caducada" as const, fila };
      }
      await trx
        .updateTable("desarrollo.confirmaciones_pendientes")
        .set({ estado: "rechazada", resuelto_en: momento })
        .where("id", "=", fila.id)
        .execute();
      return { tipo: "rechazada" as const, fila, momento };
    });

    if (resultado.tipo === "no_existe") return reply.code(404).send({ error: NO_CONFIRMACION });
    if (resultado.tipo === "resuelta") {
      return reply.code(409).send({ codigo: "confirmacion_resuelta", error: YA_RESUELTA });
    }
    if (resultado.tipo === "caducada") {
      auditarConfirmacion(app, "confirmacion.caducada", {
        usuarioId: identidad.usuarioId,
        tokenId: resultado.fila.token_id,
        orden: resultado.fila.orden,
        tareaId: resultado.fila.tarea_id,
        confirmacionId: resultado.fila.id,
      });
      return reply.code(410).send({ codigo: "confirmacion_caducada", error: CADUCADA });
    }

    auditarConfirmacion(app, "confirmacion.rechazada", {
      usuarioId: identidad.usuarioId,
      tokenId: resultado.fila.token_id,
      orden: resultado.fila.orden,
      tareaId: resultado.fila.tarea_id,
      confirmacionId: resultado.fila.id,
    });
    const respuesta: ConfirmacionRechazada = {
      id: resultado.fila.id,
      estado: "rechazada",
      resueltoEn: resultado.momento.toISOString(),
    };
    return reply.code(200).send(respuesta);
  });

  app.post(RUTA_CONFIRMAR, SOLO_PERSONAS, async (request, reply) => {
    const identidad = sesionPropia(request, reply);
    if (!identidad) return;
    reply.header("cache-control", "no-store");
    const id = idConfirmacionDe(request);
    if (id === undefined) return reply.code(404).send({ error: NO_CONFIRMACION });

    // Si es una ficha pendiente, leemos la versión desplegada fuera de la transacción para no retener bloqueos.
    let versionFicha: string | null = null;
    const previa = await t.db
      .selectFrom("desarrollo.confirmaciones_pendientes")
      .select(["orden", "tarea_id", "estado", "caduca_en"])
      .where("id", "=", id)
      .where("usuario_id", "=", identidad.usuarioId)
      .executeTakeFirst();
    if (
      previa &&
      previa.orden === "enviar-ficha" &&
      previa.estado === "pendiente" &&
      previa.caduca_en.getTime() > t.ahora().getTime()
    ) {
      const tareaPrevia = await t.db
        .selectFrom("desarrollo.tareas")
        .select("aplicacion")
        .where("id", "=", previa.tarea_id)
        .executeTakeFirst();
      const direccion = tareaPrevia
        ? t.aplicaciones.find((a) => a.clave === tareaPrevia.aplicacion)?.healthz
        : undefined;
      if (direccion) versionFicha = await t.leerVersion(direccion);
    }

    let borrado = false;
    let pantallazoBorrado: { tareaId: number; pantallazoId: number } | undefined;

    type ResultadoConfirmar =
      | { tipo: "no_existe" }
      | { tipo: "resuelta" }
      | {
          tipo: "caducada";
          fila: { id: number; token_id: number; orden: OrdenConfirmacion; tarea_id: number };
        }
      | {
          tipo: "obsoleta";
          fila: { id: number; token_id: number; orden: OrdenConfirmacion; tarea_id: number };
          motivo: string;
        }
      | {
          tipo: "sin_permiso";
          fila: { id: number; token_id: number; orden: OrdenConfirmacion; tarea_id: number };
          motivo: string;
        }
      | {
          tipo: "confirmada";
          fila: { id: number; token_id: number; orden: OrdenConfirmacion; tarea_id: number };
          momento: Date;
          actor: Actor;
          aplicacion: string;
          accionAuditoria: string;
          auditoria: ResultadoAuditoria;
          tarea: DetalleTarea | Recolocada;
        };

    let resultado: ResultadoConfirmar;
    try {
      resultado = await t.db.transaction().execute(async (trx): Promise<ResultadoConfirmar> => {
        const fila = await trx
          .selectFrom("desarrollo.confirmaciones_pendientes")
          .selectAll()
          .where("id", "=", id)
          .where("usuario_id", "=", identidad.usuarioId)
          .forUpdate()
          .executeTakeFirst();
        if (!fila) return { tipo: "no_existe" };
        if (fila.estado !== "pendiente") return { tipo: "resuelta" };
        const momento = t.ahora();
        if (fila.caduca_en.getTime() <= momento.getTime()) {
          await trx
            .updateTable("desarrollo.confirmaciones_pendientes")
            .set({ estado: "caducada", resuelto_en: momento })
            .where("id", "=", fila.id)
            .execute();
          return { tipo: "caducada", fila };
        }

        const actor: Actor = {
          ...actorDePersona(identidad, t.aplicaciones),
          asistente: { id: fila.token_id, nombre: fila.token_nombre },
        };

        try {
          if (!actor.tienePapel) throw new Rechazo(403, "No tienes acceso al tablero.");
          const tarea = await cargarTarea(trx, actor, fila.tarea_id, true);
          if (!t.aplicaciones.some((a) => a.clave === tarea.aplicacion)) {
            throw new Rechazo(409, APP_NO_CONFIGURADA);
          }

          let accionAuditoria: string;
          let auditoria: ResultadoAuditoria;
          let detalle: DetalleTarea | Recolocada;

          switch (fila.orden) {
            case "recolocar-a-resolucion": {
              exigir(actor, "recolocar", tarea.aplicacion);
              const datos = datosRecolocarConfirmacionSchema.parse(fila.datos);
              const { avisos, auditoria: aud } = await ejecutores.aplicarRecolocar(
                trx,
                fila.tarea_id,
                actor,
                tarea,
                datos,
                momento,
                undefined,
                null,
              );
              accionAuditoria = "tarea.recolocar";
              auditoria = aud;
              detalle = { ...(await detalleDe(t, trx, fila.tarea_id, actor)), avisos };
              break;
            }
            case "enviar-ficha": {
              exigir(actor, "enviarFicha", tarea.aplicacion);
              exigirFicha(actor, tarea);
              const datos = fichaSchema.parse(fila.datos);
              auditoria = await ejecutores.aplicarFicha(
                trx,
                fila.tarea_id,
                actor,
                tarea,
                datos,
                momento,
                versionFicha,
              );
              accionAuditoria = "tarea.ficha";
              detalle = await detalleDe(t, trx, fila.tarea_id, actor);
              break;
            }
            case "retirar-pantallazo": {
              exigir(actor, "retirarPantallazo", tarea.aplicacion);
              const datos = datosRetirarPantallazoConfirmacionSchema.parse(fila.datos);
              pantallazoBorrado = { tareaId: fila.tarea_id, pantallazoId: datos.pantallazoId };
              auditoria = await ejecutores.aplicarRetirarPantallazo(
                t,
                trx,
                fila.tarea_id,
                datos.pantallazoId,
                actor,
                datos.motivo,
                momento,
                () => {
                  borrado = true;
                },
              );
              accionAuditoria = "tarea.retirar_pantallazo";
              detalle = await detalleDe(t, trx, fila.tarea_id, actor);
              break;
            }
          }

          await trx
            .updateTable("desarrollo.confirmaciones_pendientes")
            .set({ estado: "confirmada", resuelto_en: momento })
            .where("id", "=", fila.id)
            .execute();

          return {
            tipo: "confirmada",
            fila,
            momento,
            actor,
            aplicacion: tarea.aplicacion,
            accionAuditoria,
            auditoria,
            tarea: detalle,
          };
        } catch (error) {
          if (error instanceof Rechazo) {
            if (error.estado === 404 || error.estado === 409 || error.estado === 422) {
              await trx
                .updateTable("desarrollo.confirmaciones_pendientes")
                .set({ estado: "obsoleta", resuelto_en: momento })
                .where("id", "=", fila.id)
                .execute();
              return { tipo: "obsoleta", fila, motivo: error.message };
            }
            if (error.estado === 403) {
              await trx
                .updateTable("desarrollo.confirmaciones_pendientes")
                .set({ estado: "obsoleta", resuelto_en: momento })
                .where("id", "=", fila.id)
                .execute();
              return { tipo: "sin_permiso", fila, motivo: error.message };
            }
          }
          throw error;
        }
      });
    } catch (error: unknown) {
      if (borrado && pantallazoBorrado) {
        request.log.error(
          {
            err: error,
            event_code: "pantallazo_sin_marcar",
            tarea: pantallazoBorrado.tareaId,
            pantallazo: pantallazoBorrado.pantallazoId,
          },
          "Pantallazo borrado sin quedar como retirado; repetir la retirada lo termina",
        );
      }
      if (error instanceof Rechazo) {
        return reply.code(error.estado).send({ error: error.message });
      }
      throw error;
    }

    if (resultado.tipo === "no_existe") return reply.code(404).send({ error: NO_CONFIRMACION });
    if (resultado.tipo === "resuelta") {
      return reply.code(409).send({ codigo: "confirmacion_resuelta", error: YA_RESUELTA });
    }
    if (resultado.tipo === "caducada") {
      auditarConfirmacion(app, "confirmacion.caducada", {
        usuarioId: identidad.usuarioId,
        tokenId: resultado.fila.token_id,
        orden: resultado.fila.orden,
        tareaId: resultado.fila.tarea_id,
        confirmacionId: resultado.fila.id,
      });
      return reply.code(410).send({ codigo: "confirmacion_caducada", error: CADUCADA });
    }
    if (resultado.tipo === "obsoleta") {
      auditarConfirmacion(app, "confirmacion.obsoleta", {
        usuarioId: identidad.usuarioId,
        tokenId: resultado.fila.token_id,
        orden: resultado.fila.orden,
        tareaId: resultado.fila.tarea_id,
        confirmacionId: resultado.fila.id,
      });
      return reply.code(409).send({ codigo: "confirmacion_obsoleta", error: resultado.motivo });
    }
    if (resultado.tipo === "sin_permiso") {
      auditarConfirmacion(app, "confirmacion.obsoleta", {
        usuarioId: identidad.usuarioId,
        tokenId: resultado.fila.token_id,
        orden: resultado.fila.orden,
        tareaId: resultado.fila.tarea_id,
        confirmacionId: resultado.fila.id,
      });
      return reply.code(403).send({ error: resultado.motivo });
    }

    auditar(t, resultado.actor, resultado.accionAuditoria, resultado.fila.tarea_id, {
      aplicacion: resultado.aplicacion,
      ...resultado.auditoria,
    });
    auditarConfirmacion(app, "confirmacion.confirmada", {
      usuarioId: identidad.usuarioId,
      tokenId: resultado.fila.token_id,
      orden: resultado.fila.orden,
      tareaId: resultado.fila.tarea_id,
      confirmacionId: resultado.fila.id,
    });
    return reply.code(200).send({
      id: resultado.fila.id,
      estado: "confirmada",
      resueltoEn: resultado.momento.toISOString(),
      tarea: resultado.tarea,
    });
  });
}
