import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import type {
  ConfirmacionConfirmada,
  ConfirmacionCreada,
  ConfirmacionRechazada,
  DetalleConfirmacion,
  ListaConfirmaciones,
} from "../shared/confirmaciones.js";
import {
  type AltaPersona,
  altaPersonaSchema,
  cambioDatosSchema,
  cambioPermisosSchema,
  MENSAJE_PERMISOS,
  normalizarDatos,
  type PermisosMarcados,
  quitarPermisosSchema,
  type ValoresLegacy,
} from "../shared/personas.js";
import { prepararDatosAlta, registrarPersonaEnBd } from "./alta-persona.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { AuthDeps } from "./auth.js";
import type { Database } from "./db.js";
import { editarPersona, rechazoDeCampos } from "./edicion-personas.js";
import { correoParaPermisos, escribirPermisos, Rechazo } from "./permisos-personas.js";
import type { Identidad } from "./suplantacion.js";
import { responderError, type UsoTokens } from "./uso-tokens.js";

/*
 * Confirmaciones pendientes de operaciones de personas y permisos pedidas con un token personal: el servidor guarda la
 * operación validada y un resumen redactado por él mismo, sin ejecutarla, durante 30 minutos. Solo la persona
 * administradora desde su sesión web, en nombre propio y sin suplantación, puede confirmarla o rechazarla.
 */

export const RUTA_CONFIRMACIONES = "/api/confirmaciones";
export const RUTA_CONFIRMACION = "/api/confirmaciones/:id";
export const RUTA_CONFIRMAR = "/api/confirmaciones/:id/confirmar";
export const RUTA_RECHAZAR = "/api/confirmaciones/:id/rechazar";

const APLICACION_NOMBRE = "Lanzadera";
const CADUCA_MS = 30 * 60_000;
const TEXTO_MAX = 2000;

const MENSAJE_PENDIENTE = "Esta operación requiere su confirmación en la Lanzadera.";
const NO_CONFIRMACION = "La confirmación no existe.";
const SOLO_SESION_PROPIA =
  "Esta operación solo se puede hacer desde su sesión web, en nombre propio.";
const SIN_CONFIRMACIONES_SUPLANTANDO =
  "Las confirmaciones no se pueden consultar ni resolver durante una suplantación.";
const SOLO_ADMINISTRADORAS = "Solo las personas administradoras pueden hacer esto.";
const YA_RESUELTA = "Esta confirmación ya se ha resuelto.";
const CADUCADA = "Esta confirmación ha caducado.";
const APLICACION_DESCONOCIDA = "La aplicación no existe en el catálogo.";
const FICHA_OCUPADA =
  "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.";

const idsConocidos = new Set(APLICACIONES_LEGACY.map((a) => a.idaplicacion));

export type DatosAltaConfirmacion = AltaPersona;
export type DatosEditarPersonaConfirmacion = z.infer<typeof cambioDatosSchema>;
export type DatosCambiarPermisosConfirmacion = {
  idAplicacion: number;
  anterior: ValoresLegacy | null;
  nuevo: PermisosMarcados;
};
export type DatosQuitarPermisosConfirmacion = {
  idAplicacion: number;
  anterior: ValoresLegacy | null;
};

export type SolicitudConfirmacion =
  | { orden: "alta-persona"; datos: DatosAltaConfirmacion }
  | {
      orden: "editar-datos-persona";
      sujetoId: number;
      datos: DatosEditarPersonaConfirmacion;
    }
  | {
      orden: "cambiar-permisos-persona";
      sujetoId: number;
      datos: DatosCambiarPermisosConfirmacion;
    }
  | {
      orden: "quitar-permisos-persona";
      sujetoId: number;
      datos: DatosQuitarPermisosConfirmacion;
    };

export type TokenConfirmacion = {
  id: number;
  nombre: string;
};

export type ContextoTextoConfirmacion = {
  /** Persona afectada, leída de la base de datos (para edición y permisos). */
  sujeto?: { nombre: string; correo: string };
  /** Nombre de la aplicación en el catálogo, leído de la base de datos (para permisos). */
  aplicacionNombre?: string;
  /** Nombres de aplicaciones por `idaplicacion`, leídos de la base de datos (para permisos iniciales en el alta). */
  aplicaciones?: ReadonlyMap<number, string>;
};

const datosCambiarPermisosSchema = z.strictObject({
  idAplicacion: z.number().int().positive(),
  anterior: cambioPermisosSchema.shape.anterior,
  nuevo: cambioPermisosSchema.shape.nuevo,
});

const datosQuitarPermisosSchema = z.strictObject({
  idAplicacion: z.number().int().positive(),
  anterior: quitarPermisosSchema.shape.anterior,
});

const ETIQUETAS_CAMPOS = [
  ["nombre", "nombre"],
  ["matricula", "matrícula"],
  ["usuarioRed", "usuario de red"],
  ["telefono", "teléfono"],
  ["movil", "móvil"],
  ["responsable", "responsable"],
] as const;

const ETIQUETAS_PERMISOS = [
  ["EsUsuarioAdministrador", "Administrador"],
  ["EsUsuarioCalidad", "Calidad"],
  ["EsUsuarioEconomia", "Economía"],
  ["EsUsuarioSecretaria", "Secretaría"],
  ["EsUsuarioTecnico", "Técnico"],
  ["EsUsuarioCalidadAvisos", "Avisos de calidad"],
] as const satisfies readonly (readonly [keyof PermisosMarcados, string])[];

const limpiarTexto = (valor: string): string => valor.replace(/[\r\n]+/g, " ").trim();

const recortarTexto = (valor: string): string =>
  valor.length > TEXTO_MAX ? `${valor.slice(0, TEXTO_MAX - 1)}…` : valor;

const personaEtiqueta = (nombre: string, correo: string): string => {
  const limpio = limpiarTexto(nombre);
  const correoLimpio = limpiarTexto(correo);
  return limpio ? `«${limpio}» (${correoLimpio})` : correoLimpio;
};

/**
 * Resumen redactado por el servidor en castellano formal a partir de los nombres, correos y aplicaciones de la base de
 * datos y del nombre del token verificado. Nunca copia valores libres arbitrarios del cliente.
 */
export function textoDeConfirmacion(
  tokenNombre: string,
  solicitud: SolicitudConfirmacion,
  contexto: ContextoTextoConfirmacion = {},
): string {
  const asistente = `mediante su asistente «${limpiarTexto(tokenNombre)}»`;
  switch (solicitud.orden) {
    case "alta-persona": {
      const persona = personaEtiqueta(solicitud.datos.nombre, solicitud.datos.correo);
      const permisos = solicitud.datos.permisos ?? [];
      if (permisos.length === 0) {
        return recortarTexto(`Registrar a ${persona} en la Lanzadera ${asistente}.`);
      }
      const nombresApps = permisos.map((p) => {
        const nombre = contexto.aplicaciones?.get(p.idAplicacion);
        return nombre ? `«${limpiarTexto(nombre)}»` : `aplicación #${p.idAplicacion}`;
      });
      return recortarTexto(
        `Registrar a ${persona} en la Lanzadera con permisos en ${nombresApps.join(", ")} ${asistente}.`,
      );
    }
    case "editar-datos-persona": {
      const persona = contexto.sujeto
        ? personaEtiqueta(contexto.sujeto.nombre, contexto.sujeto.correo)
        : `la persona #${solicitud.sujetoId}`;
      const anterior = normalizarDatos(solicitud.datos.anterior);
      const nuevo = normalizarDatos(solicitud.datos.nuevo);
      const cambios: string[] = [];
      for (const [campo, etiqueta] of ETIQUETAS_CAMPOS) {
        if (anterior[campo] !== nuevo[campo]) cambios.push(etiqueta);
      }
      if (anterior.administrador !== nuevo.administrador) {
        cambios.push(
          nuevo.administrador ? "conceder administración global" : "retirar administración global",
        );
      }
      if (anterior.activado !== nuevo.activado) {
        cambios.push(nuevo.activado ? "activar cuenta" : "desactivar cuenta");
      }
      if (cambios.length === 0) {
        return recortarTexto(`Modificar los datos de ${persona} ${asistente}.`);
      }
      return recortarTexto(
        `Modificar los datos de ${persona} (${cambios.join(", ")}) ${asistente}.`,
      );
    }
    case "cambiar-permisos-persona": {
      const persona = contexto.sujeto
        ? personaEtiqueta(contexto.sujeto.nombre, contexto.sujeto.correo)
        : `la persona #${solicitud.sujetoId}`;
      const appNombre = contexto.aplicacionNombre
        ? `«${limpiarTexto(contexto.aplicacionNombre)}»`
        : `la aplicación #${solicitud.datos.idAplicacion}`;
      const activos = ETIQUETAS_PERMISOS.filter(([clave]) => solicitud.datos.nuevo[clave]).map(
        ([, etiqueta]) => etiqueta,
      );
      return recortarTexto(
        `Cambiar los permisos de ${persona} en ${appNombre} (${activos.join(", ")}) ${asistente}.`,
      );
    }
    case "quitar-permisos-persona": {
      const persona = contexto.sujeto
        ? personaEtiqueta(contexto.sujeto.nombre, contexto.sujeto.correo)
        : `la persona #${solicitud.sujetoId}`;
      const appNombre = contexto.aplicacionNombre
        ? `«${limpiarTexto(contexto.aplicacionNombre)}»`
        : `la aplicación #${solicitud.datos.idAplicacion}`;
      return recortarTexto(`Quitar todos los permisos de ${persona} en ${appNombre} ${asistente}.`);
    }
  }
}

async function nombresAplicaciones(db: Kysely<Database>): Promise<Map<number, string>> {
  const catalogo = await db.selectFrom("aplicaciones").select(["clave", "nombre"]).execute();
  const nombrePorClave = new Map(catalogo.map((a) => [a.clave, a.nombre]));
  const resultado = new Map<number, string>();
  for (const app of APLICACIONES_LEGACY) {
    const nombre = nombrePorClave.get(app.clave);
    if (nombre) resultado.set(app.idaplicacion, nombre);
  }
  return resultado;
}

const idConfirmacionDe = (request: FastifyRequest): number | undefined => {
  const id = (request.params as { id?: string }).id ?? "";
  if (!/^\d{1,9}$/.test(id)) return undefined;
  const num = Number(id);
  return num > 0 ? num : undefined;
};

/**
 * Guarda (o reutiliza si ya existe idéntica y vigente) una confirmación pendiente para una operación pedida con un token
 * personal, tras comprobar sus precondiciones dentro de la transacción, anota `confirmacion_creada` en la auditoría y
 * responde 202.
 */
export async function crearConfirmacion(
  deps: Pick<AuthDeps, "db" | "ahora">,
  reply: FastifyReply,
  p: {
    actorId: number;
    token: TokenConfirmacion;
    solicitud: SolicitudConfirmacion;
    comprobarPrecondiciones: (trx: Transaction<Database>) => Promise<void>;
  },
): Promise<FastifyReply> {
  const { actorId, token, solicitud, comprobarPrecondiciones } = p;
  const sujetoId = "sujetoId" in solicitud ? solicitud.sujetoId : null;
  const datosJson = JSON.stringify(solicitud.datos);

  const fila = await deps.db.transaction().execute(async (trx) => {
    await comprobarPrecondiciones(trx);
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`confirmacion:${actorId}:${solicitud.orden}`}))`.execute(
      trx,
    );

    const momento = deps.ahora();
    let consultaExistente = trx
      .selectFrom("confirmaciones_pendientes")
      .select(["id", "caduca_en"])
      .where("usuario_id", "=", actorId)
      .where("token_id", "=", token.id)
      .where("orden", "=", solicitud.orden)
      .where("estado", "=", "pendiente")
      .where("caduca_en", ">", momento)
      .where(sql<boolean>`datos = ${datosJson}::jsonb`)
      .orderBy("id", "asc")
      .limit(1);
    consultaExistente =
      sujetoId === null
        ? consultaExistente.where("sujeto_id", "is", null)
        : consultaExistente.where("sujeto_id", "=", sujetoId);
    const existente = await consultaExistente.executeTakeFirst();
    if (existente) return existente;

    const contexto: ContextoTextoConfirmacion = {};
    if (sujetoId !== null) {
      const sujeto = await trx
        .selectFrom("usuarios")
        .select(["nombre", "email"])
        .where("id", "=", sujetoId)
        .executeTakeFirst();
      if (!sujeto) throw new Rechazo(404, "La persona no existe.");
      contexto.sujeto = { nombre: sujeto.nombre, correo: sujeto.email };
    }
    if (
      solicitud.orden === "cambiar-permisos-persona" ||
      solicitud.orden === "quitar-permisos-persona"
    ) {
      const apps = await nombresAplicaciones(trx);
      contexto.aplicacionNombre = apps.get(solicitud.datos.idAplicacion);
    } else if (solicitud.orden === "alta-persona" && (solicitud.datos.permisos?.length ?? 0) > 0) {
      contexto.aplicaciones = await nombresAplicaciones(trx);
    }

    const texto = textoDeConfirmacion(token.nombre, solicitud, contexto);
    const caducaEn = new Date(momento.getTime() + CADUCA_MS);
    const nueva = await trx
      .insertInto("confirmaciones_pendientes")
      .values({
        usuario_id: actorId,
        token_id: token.id,
        token_nombre: token.nombre,
        orden: solicitud.orden,
        sujeto_id: sujetoId,
        datos: solicitud.datos as Record<string, unknown>,
        texto,
        creado_en: momento,
        caduca_en: caducaEn,
        resuelto_en: null,
      })
      .returning(["id", "caduca_en"])
      .executeTakeFirstOrThrow();

    await anotarAdministracion(trx, {
      momento,
      actorId,
      accion: "confirmacion_creada",
      sujetoId: sujetoId ?? actorId,
      detalle: {
        confirmacionId: nueva.id,
        orden: solicitud.orden,
        asistenteId: token.id,
      },
    });
    return nueva;
  });

  const cuerpo: ConfirmacionCreada = {
    codigo: "confirmacion_pendiente",
    confirmacionId: fila.id,
    caducaEn: fila.caduca_en.toISOString(),
    mensaje: MENSAJE_PENDIENTE,
  };
  return reply.header("Cache-Control", "no-store").code(202).send(cuerpo);
}

/** Exige sesión web de una persona administradora en nombre propio (sin token y sin suplantación). */
async function sesionAdminPropia(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Identidad | null> {
  reply.header("Cache-Control", "no-store");
  if (request.tokenValor !== null) {
    await reply.code(403).send({ error: SOLO_SESION_PROPIA });
    return null;
  }
  const identidad = request.identidad;
  if (!identidad) {
    await reply.code(401).send({ error: "Sesión no iniciada." });
    return null;
  }
  if (identidad.suplantacion !== null) {
    await reply.code(403).send({ error: SIN_CONFIRMACIONES_SUPLANTANDO });
    return null;
  }
  if (!identidad.actorEsAdmin) {
    await reply.code(403).send({ error: SOLO_ADMINISTRADORAS });
    return null;
  }
  return identidad;
}

class ConfirmacionObsoleta extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

/** Registra las rutas de consulta y resolución de confirmaciones pendientes de la Lanzadera. */
export function registrarConfirmaciones(
  app: FastifyInstance,
  deps: Pick<AuthDeps, "db" | "ahora">,
  usoTokens: UsoTokens,
): void {
  const { db, ahora } = deps;

  app.get(RUTA_CONFIRMACIONES, async (request, reply) => {
    const identidad = await sesionAdminPropia(request, reply);
    if (!identidad) return;
    const momento = ahora();
    const filas = await db
      .selectFrom("confirmaciones_pendientes")
      .select(["id", "texto", "creado_en", "caduca_en"])
      .where("usuario_id", "=", identidad.actorId)
      .where("estado", "=", "pendiente")
      .where("caduca_en", ">", momento)
      .orderBy("creado_en", "desc")
      .orderBy("id", "desc")
      .execute();
    const respuesta: ListaConfirmaciones = {
      confirmaciones: filas.map((f) => ({
        id: f.id,
        aplicacion: APLICACION_NOMBRE,
        texto: f.texto,
        creadoEn: f.creado_en.toISOString(),
        caducaEn: f.caduca_en.toISOString(),
      })),
    };
    return reply.send(respuesta);
  });

  app.get(RUTA_CONFIRMACION, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    let usuarioId: number;
    let tokenId: number | null = null;
    if (request.tokenValor !== null) {
      const token = await usoTokens.comprobar(request.tokenValor, request.ip);
      if (!token.ok) {
        await responderError(request, reply, token);
        return;
      }
      if (!token.ficha.esAdministrador) {
        return reply.code(403).send({ error: SOLO_ADMINISTRADORAS });
      }
      await usoTokens.anotarUso(request, token);
      usuarioId = token.usuarioId;
      tokenId = token.id;
    } else {
      const identidad = await sesionAdminPropia(request, reply);
      if (!identidad) return;
      usuarioId = identidad.actorId;
    }
    const id = idConfirmacionDe(request);
    if (id === undefined) return reply.code(404).send({ error: NO_CONFIRMACION });

    let consulta = db
      .selectFrom("confirmaciones_pendientes")
      .select(["id", "orden", "texto", "estado", "creado_en", "caduca_en", "resuelto_en"])
      .where("id", "=", id)
      .where("usuario_id", "=", usuarioId);
    if (tokenId !== null) {
      consulta = consulta.where("token_id", "=", tokenId);
    }
    const fila = await consulta.executeTakeFirst();
    if (!fila) return reply.code(404).send({ error: NO_CONFIRMACION });

    const momento = ahora();
    const estado =
      fila.estado === "pendiente" && fila.caduca_en.getTime() <= momento.getTime()
        ? "caducada"
        : fila.estado;
    const respuesta: DetalleConfirmacion = {
      id: fila.id,
      orden: fila.orden,
      aplicacion: APLICACION_NOMBRE,
      texto: fila.texto,
      estado,
      creadoEn: fila.creado_en.toISOString(),
      caducaEn: fila.caduca_en.toISOString(),
      resueltoEn: fila.resuelto_en?.toISOString() ?? null,
    };
    return reply.send(respuesta);
  });

  app.post(RUTA_CONFIRMAR, async (request, reply) => {
    const identidad = await sesionAdminPropia(request, reply);
    if (!identidad) return;
    const id = idConfirmacionDe(request);
    if (id === undefined) return reply.code(404).send({ error: NO_CONFIRMACION });

    const momento = ahora();
    type ResultadoConfirmar =
      | { tipo: "no_existe" }
      | { tipo: "resuelta" }
      | { tipo: "caducada" }
      | { tipo: "confirmada"; confirmacionId: number; resultado: Record<string, unknown> };

    let resultado: ResultadoConfirmar;
    try {
      resultado = await db.transaction().execute(async (trx): Promise<ResultadoConfirmar> => {
        const fila = await trx
          .selectFrom("confirmaciones_pendientes")
          .selectAll()
          .where("id", "=", id)
          .where("usuario_id", "=", identidad.actorId)
          .forUpdate()
          .executeTakeFirst();
        if (!fila) return { tipo: "no_existe" };
        if (fila.estado !== "pendiente") return { tipo: "resuelta" };
        if (fila.caduca_en.getTime() <= momento.getTime()) {
          await trx
            .updateTable("confirmaciones_pendientes")
            .set({ estado: "caducada", resuelto_en: momento })
            .where("id", "=", fila.id)
            .execute();
          return { tipo: "caducada" };
        }

        try {
          let createdId: number | undefined;
          let salida: Record<string, unknown>;

          switch (fila.orden) {
            case "alta-persona": {
              const datos = altaPersonaSchema.parse(fila.datos);
              if ((datos.permisos ?? []).some((a) => !idsConocidos.has(a.idAplicacion))) {
                throw new Rechazo(400, MENSAJE_PERMISOS);
              }
              const preparada = prepararDatosAlta(datos);
              if (!preparada.ok) throw rechazoDeCampos(400, preparada.errores);
              createdId = await registrarPersonaEnBd(trx, {
                alta: preparada.datos,
                actorId: identidad.actorId,
                momento,
                asistenteId: fila.token_id,
              });
              salida = {
                id: createdId,
                correo: preparada.datos.correo,
                nombre: preparada.datos.nombre,
              };
              break;
            }
            case "editar-datos-persona": {
              if (fila.sujeto_id === null) {
                throw new Error("Confirmación de edición sin persona asociada.");
              }
              const datos = cambioDatosSchema.parse(fila.datos);
              const guardados = await editarPersona(trx, {
                momento,
                actorId: identidad.actorId,
                sujetoId: fila.sujeto_id,
                anterior: datos.anterior,
                nuevo: datos.nuevo,
                asistenteId: fila.token_id,
              });
              salida = { datos: guardados };
              break;
            }
            case "cambiar-permisos-persona": {
              if (fila.sujeto_id === null) {
                throw new Error("Confirmación de permisos sin persona asociada.");
              }
              const datos = datosCambiarPermisosSchema.parse(fila.datos);
              if (!idsConocidos.has(datos.idAplicacion)) {
                throw new Rechazo(404, APLICACION_DESCONOCIDA);
              }
              const persona = await trx
                .selectFrom("usuarios")
                .select("email")
                .where("id", "=", fila.sujeto_id)
                .executeTakeFirst();
              if (!persona) throw new Rechazo(404, "La persona no existe.");
              const correo = await correoParaPermisos(trx, persona.email);
              const permisos = await escribirPermisos(trx, {
                momento,
                actorId: identidad.actorId,
                sujetoId: fila.sujeto_id,
                correo,
                idAplicacion: datos.idAplicacion,
                anterior: datos.anterior,
                nuevo: datos.nuevo,
                asistenteId: fila.token_id,
              });
              salida = { permisos };
              break;
            }
            case "quitar-permisos-persona": {
              if (fila.sujeto_id === null) {
                throw new Error("Confirmación de retirada de permisos sin persona asociada.");
              }
              const datos = datosQuitarPermisosSchema.parse(fila.datos);
              if (!idsConocidos.has(datos.idAplicacion)) {
                throw new Rechazo(404, APLICACION_DESCONOCIDA);
              }
              const persona = await trx
                .selectFrom("usuarios")
                .select("email")
                .where("id", "=", fila.sujeto_id)
                .executeTakeFirst();
              if (!persona) throw new Rechazo(404, "La persona no existe.");
              const correo = await correoParaPermisos(trx, persona.email);
              const permisos = await escribirPermisos(trx, {
                momento,
                actorId: identidad.actorId,
                sujetoId: fila.sujeto_id,
                correo,
                idAplicacion: datos.idAplicacion,
                anterior: datos.anterior,
                nuevo: null,
                asistenteId: fila.token_id,
              });
              salida = { permisos };
              break;
            }
          }

          await trx
            .updateTable("confirmaciones_pendientes")
            .set({ estado: "confirmada", resuelto_en: momento })
            .where("id", "=", fila.id)
            .execute();

          await anotarAdministracion(trx, {
            momento,
            actorId: identidad.actorId,
            accion: "confirmacion_confirmada",
            sujetoId: createdId ?? fila.sujeto_id ?? identidad.actorId,
            detalle: {
              confirmacionId: fila.id,
              orden: fila.orden,
              asistenteId: fila.token_id,
            },
          });

          return { tipo: "confirmada", confirmacionId: fila.id, resultado: salida };
        } catch (error) {
          if (
            error instanceof Rechazo &&
            (error.estado === 400 || error.estado === 404 || error.estado === 409)
          ) {
            // Relanzamos para deshacer cualquier escritura parcial de la operación antes de marcarla obsoleta.
            throw new ConfirmacionObsoleta(error.message);
          }
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof ConfirmacionObsoleta) {
        await db
          .updateTable("confirmaciones_pendientes")
          .set({ estado: "obsoleta", resuelto_en: momento })
          .where("id", "=", id)
          .where("usuario_id", "=", identidad.actorId)
          .where("estado", "=", "pendiente")
          .execute();
        return reply.code(409).send({ codigo: "confirmacion_obsoleta", error: error.motivo });
      }
      if ((error as { code?: string } | null)?.code === "55P03") {
        return reply.code(503).send({ error: FICHA_OCUPADA });
      }
      throw error;
    }

    if (resultado.tipo === "no_existe") return reply.code(404).send({ error: NO_CONFIRMACION });
    if (resultado.tipo === "resuelta") {
      return reply.code(409).send({ codigo: "confirmacion_ya_resuelta", error: YA_RESUELTA });
    }
    if (resultado.tipo === "caducada") {
      return reply.code(410).send({ codigo: "confirmacion_caducada", error: CADUCADA });
    }
    const cuerpo: ConfirmacionConfirmada = {
      confirmacionId: resultado.confirmacionId,
      estado: "confirmada",
      resultado: resultado.resultado,
    };
    return reply.code(200).send(cuerpo);
  });

  app.post(RUTA_RECHAZAR, async (request, reply) => {
    const identidad = await sesionAdminPropia(request, reply);
    if (!identidad) return;
    const id = idConfirmacionDe(request);
    if (id === undefined) return reply.code(404).send({ error: NO_CONFIRMACION });

    const momento = ahora();
    const resultado = await db.transaction().execute(async (trx) => {
      const fila = await trx
        .selectFrom("confirmaciones_pendientes")
        .selectAll()
        .where("id", "=", id)
        .where("usuario_id", "=", identidad.actorId)
        .forUpdate()
        .executeTakeFirst();
      if (!fila) return { tipo: "no_existe" as const };
      if (fila.estado !== "pendiente") return { tipo: "resuelta" as const };
      if (fila.caduca_en.getTime() <= momento.getTime()) {
        await trx
          .updateTable("confirmaciones_pendientes")
          .set({ estado: "caducada", resuelto_en: momento })
          .where("id", "=", fila.id)
          .execute();
        return { tipo: "caducada" as const };
      }
      await trx
        .updateTable("confirmaciones_pendientes")
        .set({ estado: "rechazada", resuelto_en: momento })
        .where("id", "=", fila.id)
        .execute();
      await anotarAdministracion(trx, {
        momento,
        actorId: identidad.actorId,
        accion: "confirmacion_rechazada",
        sujetoId: fila.sujeto_id ?? identidad.actorId,
        detalle: {
          confirmacionId: fila.id,
          orden: fila.orden,
          asistenteId: fila.token_id,
        },
      });
      return { tipo: "rechazada" as const, confirmacionId: fila.id };
    });

    if (resultado.tipo === "no_existe") return reply.code(404).send({ error: NO_CONFIRMACION });
    if (resultado.tipo === "resuelta") {
      return reply.code(409).send({ codigo: "confirmacion_ya_resuelta", error: YA_RESUELTA });
    }
    if (resultado.tipo === "caducada") {
      return reply.code(410).send({ codigo: "confirmacion_caducada", error: CADUCADA });
    }
    const cuerpo: ConfirmacionRechazada = {
      confirmacionId: resultado.confirmacionId,
      estado: "rechazada",
    };
    return reply.code(200).send(cuerpo);
  });
}
