import { randomBytes } from "node:crypto";
import type { ResolverIdentidad } from "@dys/identidad";
import { CABECERA_PASE } from "@dys/identidad/pase-esquema";
import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { jwtVerify, SignJWT } from "jose";
import type { Kysely } from "kysely";
import {
  type Alcance,
  RUTA_TOKEN,
  RUTA_YO_MAQUINA,
  TOKEN_SEGUNDOS,
  type TokenRespuesta,
  tokenPeticionSchema,
  type YoMaquina,
} from "../shared/maquinas.js";
import { autorMaquina } from "./clientes.js";
import type { Aplicacion } from "./config.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";
import { crearLimitador, LIMITES_POR_DEFECTO, type OpcionesLimite } from "./limite-token.js";

/*
 * Entrada máquina a máquina. Cada cliente tiene su secreto (solo se guarda su hash argon2) y sus alcances. El
 * token solo dice QUIÉN es el cliente y con qué versión de secreto lo pidió: los alcances, la revocación y la
 * caducidad del secreto se leen de la base en cada petición, así que rotar o revocar invalida lo ya emitido en
 * la siguiente llamada. Es independiente del pase de las personas y nunca se mezclan: un Bearer se valora solo
 * como token de máquina, y si llega junto a un pase la petición se rechaza.
 */

export const EMISOR = "servicios-comunes";
export const AUDIENCIA = "servicios-comunes/maquinas";
/** El token no puede venir del futuro más que esto (relojes de réplicas distintas). Caduca exactamente a su `exp`. */
const TOLERANCIA_RELOJ_S = 5;

const NO_CONFIGURADA = "La entrada de máquinas no está configurada.";
const NO_VALIDAS = "Credenciales de cliente no válidas.";
const DEMASIADOS = "Demasiados intentos: espera antes de pedir otro token.";
const SIN_SESION = "Sesión no iniciada.";
const SOLO_PERSONAS = "Esta operación es solo para personas.";
const FORMATO_CLIENT_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;
/** El esquema (sin distinguir mayúsculas) y un solo token. */
const ESQUEMA_BEARER = /^bearer(?:[ \t]|$)/i;
const BEARER = /^bearer[ \t]+(\S+)$/i;

/** Cuántas veces trae la petición la cabecera `Authorization`, según las cabeceras crudas (Node descarta las repetidas). */
const vecesAuthorization = (request: FastifyRequest): number =>
  request.raw.rawHeaders.filter(
    (texto, i) => i % 2 === 0 && texto.toLowerCase() === "authorization",
  ).length;

export type Maquina = {
  clientId: string;
  nombre: string;
  /** Los de la fila del cliente en la base, no los del token. */
  alcances: readonly Alcance[];
  /** Autor de todo lo que hace este cliente en el historial. */
  autor: string;
  secretoCaducaEn: Date;
};

declare module "fastify" {
  interface FastifyRequest {
    /** El cliente máquina de la petición; `null` si no es una máquina. */
    maquina: Maquina | null;
  }
}

/** Compara un secreto con su hash argon2; se inyecta en las pruebas para contar el trabajo hecho. */
export type VerificarSecreto = (hashDelSecreto: string, secreto: string) => Promise<boolean>;

export type OpcionesMaquinas = {
  verificar?: VerificarSecreto;
  /** Crea el hash de relleno al arrancar; se inyecta en las pruebas para que falle. */
  cifrar?: (texto: string) => Promise<string>;
  limites?: OpcionesLimite;
};

export type EntradaMaquina = {
  /** Envuelve el resolver de personas: un Bearer solo lo valora la entrada de máquinas. */
  resolver(personas: ResolverIdentidad): ResolverIdentidad;
  /** Hook `onRequest` (después del de acceso): una máquina solo llega a las rutas marcadas para ella. */
  guardia(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  /** `POST /api/token` y `GET /api/yo-maquina`. */
  registrarRutas(): void;
};

export async function crearEntradaMaquina(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  secretoJwt: string | undefined,
  aplicaciones: readonly Aplicacion[],
  { verificar = verify, cifrar = hash, limites = LIMITES_POR_DEFECTO }: OpcionesMaquinas = {},
): Promise<EntradaMaquina> {
  app.decorateRequest("maquina", null);
  const clave = secretoJwt ? new TextEncoder().encode(secretoJwt) : undefined;
  const limitador = crearLimitador(ahora, limites);
  const segundos = () => Math.floor(ahora().getTime() / 1000);
  // Hash con los mismos parámetros que los reales: verificarlo cuando el cliente no existe iguala el trabajo.
  // Si no se puede crear, el servicio no arranca: sin él, un cliente desconocido se distinguiría de los demás.
  const relleno = clave ? await cifrar(randomBytes(16).toString("hex")) : undefined;

  const cliente = (clientId: string) =>
    db
      .selectFrom("desarrollo.clientes")
      .select([
        "client_id",
        "nombre",
        "secreto_hash",
        "alcances",
        "version_secreto",
        "secreto_caduca_en",
        "revocado_en",
      ])
      .where("client_id", "=", clientId)
      .executeTakeFirst();

  function registrarToken() {
    app.post(
      RUTA_TOKEN,
      {
        onRequest: async (request, reply) => {
          reply.header("cache-control", "no-store");
          const sitio = request.headers["sec-fetch-site"];
          if (sitio !== undefined && sitio !== "same-origin") {
            return reply.code(403).send({ error: "Petición rechazada: viene de otro sitio." });
          }
          const tipo = (request.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
          if (tipo !== "application/json") {
            return reply.code(415).send({ error: "Tipo de contenido no admitido." });
          }
        },
      },
      async (request, reply) => {
        if (!clave || !relleno) return reply.code(503).send({ error: NO_CONFIGURADA });
        const cuerpo = tokenPeticionSchema.safeParse(request.body);
        const clientId = cuerpo.success ? cuerpo.data.client_id : undefined;
        // El límite va antes de cualquier trabajo (también de validar el cuerpo contra la base y de argon2).
        const claveCliente = clientId && FORMATO_CLIENT_ID.test(clientId) ? clientId : "-";
        const veredicto = limitador.admitir(
          request.ip,
          clientId === undefined ? undefined : claveCliente,
        );
        if (!veredicto.ok) {
          auditar(request, claveCliente, "limite");
          return reply
            .code(429)
            .header("retry-after", String(veredicto.reintentarEnSegundos))
            .send({ error: DEMASIADOS });
        }
        if (!cuerpo.success) {
          return reply.code(400).send({ error: "Petición no válida: client_id, client_secret." });
        }
        const { client_id: id, client_secret: secreto } = cuerpo.data;
        const fila = await (FORMATO_CLIENT_ID.test(id) ? cliente(id) : undefined)?.catch(
          (error: unknown) => {
            veredicto.anular();
            throw error;
          },
        );
        // Una sola verificación argon2 en todos los casos: cliente inexistente, secreto erróneo, revocado o caducado.
        const coincide = await verificar(fila?.secreto_hash ?? relleno, secreto).catch(() => false);
        // El motivo solo va al registro: la respuesta es siempre la misma.
        const motivo = !fila
          ? "desconocido"
          : fila.revocado_en
            ? "revocado"
            : fila.secreto_caduca_en.getTime() <= ahora().getTime()
              ? "caducado"
              : !coincide
                ? "secreto"
                : undefined;
        auditar(request, fila?.client_id ?? claveCliente, motivo);
        if (motivo || !fila) return reply.code(401).send({ error: NO_VALIDAS });
        // El intento sale bien: no gasta la cuota estricta de fallos (solo el trabajo de argon2).
        veredicto.acierto();
        const iat = segundos();
        const token = await new SignJWT({
          scope: fila.alcances.join(" "),
          sv: fila.version_secreto,
        })
          .setProtectedHeader({ alg: "HS256" })
          .setIssuer(EMISOR)
          .setAudience(AUDIENCIA)
          .setSubject(fila.client_id)
          .setIssuedAt(iat)
          .setExpirationTime(iat + TOKEN_SEGUNDOS)
          .sign(clave);
        const respuesta: TokenRespuesta = {
          access_token: token,
          token_type: "Bearer",
          expires_in: TOKEN_SEGUNDOS,
        };
        return respuesta;
      },
    );
  }

  /** Nunca lleva el secreto ni el token; el `client_id` solo si tiene el formato válido. */
  function auditar(request: FastifyRequest, clientId: string, motivo: string | undefined) {
    app.observability.audit({
      action: "maquina.token",
      outcome: motivo ? "failure" : "success",
      resource: { type: "cliente_maquina", id: clientId },
      message: motivo ? "Machine token refused" : "Machine token issued",
      details: { client_id: clientId, ip: request.ip, ...(motivo && { motivo }) },
    });
  }

  /**
   * El cliente de un `Authorization: Bearer` válido, o `null`. Comprueba firma, algoritmo fijo, emisor,
   * audiencia, caducidad y que no venga del futuro; y en cada petición, que el cliente exista, no esté
   * revocado, su secreto no haya caducado y el token sea de la versión de secreto y de los alcances actuales.
   */
  async function autenticar(cabecera: string): Promise<Maquina | null> {
    const token = BEARER.exec(cabecera)?.[1];
    if (!clave || !token) return null;
    let sub: unknown;
    let scope: unknown;
    let sv: unknown;
    try {
      const { payload } = await jwtVerify(token, clave, {
        algorithms: ["HS256"],
        issuer: EMISOR,
        audience: AUDIENCIA,
        currentDate: ahora(),
        requiredClaims: ["iss", "aud", "sub", "iat", "exp", "scope", "sv"],
      });
      // Ni del futuro (más allá del margen de relojes) ni más viejo que su duración: `exp` solo no basta si
      // alguien firmase un token de vida larga.
      if (typeof payload.iat !== "number") return null;
      const edad = segundos() - payload.iat;
      if (edad < -TOLERANCIA_RELOJ_S || edad > TOKEN_SEGUNDOS) return null;
      ({ sub, scope, sv } = payload);
    } catch {
      return null;
    }
    if (typeof sub !== "string" || typeof scope !== "string" || typeof sv !== "number") return null;
    const fila = FORMATO_CLIENT_ID.test(sub) ? await cliente(sub) : undefined;
    if (
      !fila ||
      fila.revocado_en ||
      fila.secreto_caduca_en.getTime() <= ahora().getTime() ||
      fila.version_secreto !== sv ||
      scope !== fila.alcances.join(" ")
    ) {
      return null;
    }
    return {
      clientId: fila.client_id,
      nombre: fila.nombre,
      alcances: fila.alcances,
      autor: autorMaquina(fila.nombre),
      secretoCaducaEn: fila.secreto_caduca_en,
    };
  }

  return {
    resolver: (personas) => async (request) => {
      // Dos cabeceras Authorization: no se sabe cuál vale, y Node solo enseña la primera. Nunca se acepta ninguna.
      if (vecesAuthorization(request) > 1) {
        request.log.warn(
          { motivo: "authorization_repetida" },
          "Petición con Authorization repetida rechazada",
        );
        return null;
      }
      const cabecera = request.headers.authorization;
      if (typeof cabecera !== "string" || !ESQUEMA_BEARER.test(cabecera)) return personas(request);
      // Con un Bearer, nunca se mira el pase: si vienen los dos, no se sabe quién pide y no se acepta ninguno.
      if (request.headers[CABECERA_PASE] !== undefined) {
        request.log.warn({ motivo: "pase_y_bearer" }, "Petición con pase y Bearer rechazada");
        return null;
      }
      const maquina = await autenticar(cabecera);
      if (!maquina) {
        request.log.warn({ motivo: "bearer_no_valido" }, "Bearer rechazado");
        return null;
      }
      request.maquina = maquina;
      // Identidad sin papel alguno: si una ruta de personas llegara a verla, sería un 403, no un acceso.
      const identidad: Identidad = {
        usuarioId: `maquina:${maquina.clientId}`,
        nombre: maquina.autor,
        adminGeneral: false,
        permisosPorAplicacion: {},
      };
      return identidad;
    },

    async guardia(request, reply) {
      if (!request.maquina) return;
      const url = request.routeOptions.url;
      if (url === RUTA_TOKEN || url === "/api/healthz") return;
      const config = request.routeOptions.config as { maquina?: boolean } | undefined;
      if (config?.maquina === false) return reply.code(403).send({ error: SOLO_PERSONAS });
      // Sin enrutar (404), ruta de personas o cualquier forma rara de escribirla: no abre nada.
      if (config?.maquina !== true) return reply.code(401).send({ error: SIN_SESION });
    },

    registrarRutas() {
      registrarToken();
      app.get(RUTA_YO_MAQUINA, { config: { maquina: true } }, async (request, reply) => {
        const maquina = request.maquina;
        if (!maquina)
          return reply.code(403).send({ error: "Esta ruta es solo para clientes máquina." });
        const respuesta: YoMaquina = {
          clientId: maquina.clientId,
          nombre: maquina.nombre,
          alcances: [...maquina.alcances],
          secretoCaducaEn: maquina.secretoCaducaEn.toISOString(),
          aplicaciones: aplicaciones.map(({ clave, nombre, repositorio }) => ({
            clave,
            nombre,
            repositorio,
          })),
        };
        return respuesta;
      });
    },
  };
}
