import {
  crearAdaptadorPase,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  tieneAcceso,
} from "@dys/identidad";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import type { Perfil } from "../../../shared/perfil.js";
import { RUTA_RESUMEN } from "../../../shared/resumen.js";
import { registrarAvisos } from "../../avisos.js";
import { registrarControlSuplantacion } from "../../control-suplantacion.js";
import type { Database } from "../../db.js";
import type { ProveedorIdentidad } from "../puerto.js";
import {
  ConflictoPersona,
  cabeEnLaBase,
  enlazarActor,
  enlazarPersona,
  type Separadas,
} from "./personas.js";

/** La clave de Expedientes en la Lanzadera (`apps/lanzadera/config/aplicaciones.json`). */
const AUD = "expedientes";

export type ConfigLanzadera = {
  /** Claves públicas de la Lanzadera (`LANZADERA_JWKS`). */
  jwks: Parameters<typeof crearVerificadorPase>[0]["jwks"];
  suplantacionPermitida: boolean;
};

/** Un pase válido que Expedientes no puede atender: responde con su código y su mensaje. */
export class PaseNoAtendido extends Error {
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
const FUERA_DE_RANGO =
  "Expedientes no puede usar tu cuenta de la Lanzadera. Avisa a quien la administra.";

/**
 * Los permisos del pase como perfil de la web. El Access solo mira si la persona es administradora para
 * dejarla escribir (`Usuario.cls`, `EsAdministradorCalculado`); los demás permisos dan lectura.
 * `null` si no tiene acceso.
 */
export function perfilDelPase(
  pase: Pick<PaseVerificado, "admin_general" | "permisos">,
): Perfil | null {
  if (!tieneAcceso(pase.permisos, pase.admin_general)) return null;
  return pase.admin_general || pase.permisos?.EsUsuarioAdministrador ? "Tramitación" : "Consulta";
}

/**
 * La lectura de los totales para la portada: GET, esa ruta y sin consulta. Solo vale lo que la puerta y la Lanzadera
 * también dejan pasar como lectura de la portada; cualquier otra forma de escribirla es una entrada como las demás.
 */
const esLecturaDeResumen = (request: FastifyRequest) =>
  request.method === "GET" && request.url === RUTA_RESUMEN;

/**
 * Adaptador del pase de la Lanzadera: no hay inicio de sesión, sesiones, cookie ni «Ver como» propios.
 * `anotar` recibe el motivo de cada rechazo y las filas separadas, solo con identificadores.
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
  anotar: (nota: NotaPase | (NotaPase & Separadas & { idLanzadera: number })) => void;
}): ProveedorIdentidad {
  const resolverPase = crearAdaptadorPase<IdentidadBase & { pase: PaseVerificado }>({
    verificador: crearVerificadorPase({
      jwks,
      aud: AUD,
      ahora,
      // Esta aplicación comprueba los ámbitos del token en cada petición (`ambitos.ts`) y rechaza lo que un token no hace.
      admiteTokens: true,
      // Los rechazos ya los anota el adaptador; aquí solo lo que un pase válido trae de más.
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
    aIdentidad: (pase) => {
      if (pase.token && pase.suplantacion) {
        throw new Error("Un pase de token no puede llevar suplantación.");
      }
      return { usuarioId: String(pase.sub), nombre: pase.nombre, pase };
    },
    suplantacionPermitida,
    alAnotar: (nota) => anotar(nota),
  });

  const enlazar = async ({ sub, correo, nombre, usuario_red, suplantacion: s }: PaseVerificado) => {
    if (!cabeEnLaBase(sub) || (s && !cabeEnLaBase(s.actor_id_lanzadera))) {
      anotar({ motivo: "id_fuera_de_rango" });
      throw new PaseNoAtendido(409, FUERA_DE_RANGO);
    }
    try {
      const id = await enlazarPersona(
        db,
        { idLanzadera: sub, correo, nombre, usuarioRed: usuario_red },
        (filas) => anotar({ motivo: "fila_provisional_separada", idLanzadera: sub, ...filas }),
      );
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

  // La portada la mira quien aún no ha abierto la aplicación: nadie se da de alta ni se actualiza por mirarla.
  const sinRegistrar = (pase: PaseVerificado, perfil: Perfil) => {
    const usuarioId = `lanzadera-${pase.sub}`;
    const s = pase.token ? undefined : pase.suplantacion;
    return {
      usuarioId,
      nombre: pase.nombre,
      perfil,
      esAdmin: pase.admin_general,
      idLanzadera: pase.sub,
      usuarioRed: pase.usuario_red?.trim() || null,
      sinRegistrar: true as const,
      ...(pase.token && { token: pase.token }),
      ...(s && {
        suplantacion: {
          actor: { id: `lanzadera-${s.actor_id_lanzadera}`, nombre: s.actor_nombre },
          sujeto: { id: usuarioId, nombre: pase.nombre },
          modo: s.modo,
        },
      }),
    };
  };

  return {
    resolverIdentidad: async (request) => {
      const resuelta = await resolverPase(request);
      if (!resuelta) return null;
      const { pase } = resuelta;
      if (pase.token && pase.suplantacion) {
        anotar({ motivo: "token_con_suplantacion" });
        return null;
      }
      const perfil = perfilDelPase(pase);
      if (!perfil) {
        anotar({ motivo: "sin_acceso" });
        throw new PaseNoAtendido(403, SIN_ACCESO);
      }
      if (esLecturaDeResumen(request)) return sinRegistrar(pase, perfil);
      const { id, suplantacion } = await enlazar(pase);
      return {
        usuarioId: String(id),
        nombre: pase.nombre,
        perfil,
        esAdmin: pase.admin_general,
        idLanzadera: pase.sub,
        usuarioRed: pase.usuario_red?.trim() || null,
        ...(pase.token && { token: pase.token }),
        ...(!pase.token && suplantacion && { suplantacion }),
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
