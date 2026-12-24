import {
  crearAdaptadorPase,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
} from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import type { Perfil } from "../../../shared/perfil.js";
import { registrarAvisos } from "../../avisos.js";
import { registrarControlSuplantacion } from "../../control-suplantacion.js";
import type { Database } from "../../db.js";
import type { ProveedorIdentidad } from "../puerto.js";
import { ConflictoPersona, enlazarActor, enlazarPersona } from "./personas.js";

/** La clave de Expedientes en la Lanzadera (`apps/lanzadera/config/aplicaciones.json`). */
const AUD = "expedientes";

export type ConfigLanzadera = {
  /** Claves públicas de la Lanzadera (`LANZADERA_JWKS`). */
  jwks: Parameters<typeof crearVerificadorPase>[0]["jwks"];
  suplantacionPermitida: boolean;
};

/** Un pase válido que Expedientes no puede atender: responde con su código y su mensaje. */
class PaseNoAtendido extends Error {
  constructor(
    readonly statusCode: 403 | 409,
    message: string,
  ) {
    super(message);
  }
}
const SIN_ACCESO = "No tienes acceso a Expedientes. Pídelo a quien administra la Lanzadera.";
const CONFLICTO =
  "Tus datos de la Lanzadera chocan con los de otra cuenta de Expedientes. Avisa a quien administra la aplicación.";

/**
 * Los permisos del pase como perfil de la web. El Access solo mira si la persona es administradora para
 * dejarla escribir (`Usuario.cls`, `EsAdministradorCalculado`); los demás permisos dan lectura.
 * `null` si no tiene acceso. `EsUsuarioCalidadAvisos` no da acceso.
 */
export function perfilDelPase(
  pase: Pick<PaseVerificado, "admin_general" | "permisos">,
): Perfil | null {
  if (pase.admin_general) return "Tramitación";
  const p = pase.permisos;
  if (!p || p.EsUsuarioSinAcceso) return null;
  if (p.EsUsuarioAdministrador) return "Tramitación";
  return p.EsUsuarioCalidad || p.EsUsuarioEconomia || p.EsUsuarioSecretaria || p.EsUsuarioTecnico
    ? "Consulta"
    : null;
}

/**
 * Adaptador del pase de la Lanzadera: no hay inicio de sesión, sesiones, cookie ni «Ver como» propios.
 * `anotar` recibe el motivo de cada rechazo, nunca el pase ni datos personales.
 */
export function crearIdentidadLanzadera({
  db,
  ahora,
  jwks,
  suplantacionPermitida,
  anotar,
}: ConfigLanzadera & {
  db: Kysely<Database>;
  ahora: () => Date;
  anotar: (nota: NotaPase) => void;
}): ProveedorIdentidad {
  const resolverPase = crearAdaptadorPase<IdentidadBase & { pase: PaseVerificado }>({
    verificador: crearVerificadorPase({
      jwks,
      aud: AUD,
      ahora,
      // Los rechazos ya los anota el adaptador; aquí solo lo que un pase válido trae de más.
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
    aIdentidad: (pase) => ({ usuarioId: String(pase.sub), nombre: pase.nombre, pase }),
    suplantacionPermitida,
    alAnotar: (nota) => anotar(nota),
  });

  const enlazar = async ({ sub, correo, nombre, usuario_red, suplantacion: s }: PaseVerificado) => {
    try {
      const id = await enlazarPersona(db, {
        idLanzadera: sub,
        correo,
        nombre,
        usuarioRed: usuario_red,
      });
      if (!s) return { id };
      const actorId = await enlazarActor(db, {
        idLanzadera: s.actor_id_lanzadera,
        nombre: s.actor_nombre,
      });
      return {
        id,
        suplantacion: {
          actor: { id: String(actorId), nombre: s.actor_nombre },
          sujeto: { id: String(id), nombre },
          modo: s.modo,
        },
      };
    } catch (error) {
      if (!(error instanceof ConflictoPersona)) throw error;
      anotar({ motivo: "conflicto_de_persona" });
      throw new PaseNoAtendido(409, CONFLICTO);
    }
  };

  return {
    resolverIdentidad: async (request) => {
      const resuelta = await resolverPase(request);
      if (!resuelta) return null;
      const { pase } = resuelta;
      const perfil = perfilDelPase(pase);
      if (!perfil) {
        anotar({ motivo: "sin_acceso" });
        throw new PaseNoAtendido(403, SIN_ACCESO);
      }
      const { id, suplantacion } = await enlazar(pase);
      return {
        usuarioId: String(id),
        nombre: pase.nombre,
        perfil,
        esAdmin: pase.admin_general,
        idLanzadera: pase.sub,
        usuarioRed: pase.usuario_red?.trim() || null,
        ...(suplantacion && { suplantacion }),
      };
    },
    rutasPublicas: [],
    registrar: (app: FastifyInstance) => {
      // La suplantación la inicia y la termina la Lanzadera: aquí ninguna ruta queda fuera del control.
      registrarControlSuplantacion(
        app,
        { db, ahora },
        {
          rutasDeControl: new Set(),
          datosPropios: () => ({ suplantacionId: null, motivoActuar: null }),
        },
      );
      registrarAvisos(app, { db });
    },
  };
}

/** Va antes que las rutas. Da a los rechazos la forma `{ error }` del resto de la API. */
export function registrarRechazosDelPase(app: FastifyInstance): void {
  app.setErrorHandler((error, _request, reply) =>
    error instanceof PaseNoAtendido
      ? reply.code(error.statusCode).send({ error: error.message })
      : reply.send(error),
  );
}
