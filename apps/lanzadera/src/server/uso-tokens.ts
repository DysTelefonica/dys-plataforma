import { RUTA_ORDENES } from "@dys/identidad/ordenes";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ambitosDe } from "../shared/ambitos.js";
import { PREFIJO_DYS } from "../shared/tokens.js";
import type { AplicacionConToken } from "./aplicaciones-con-token.js";
import { type AuthDeps, crearLimiteIp, VENTANA_INTENTOS_MS } from "./auth.js";
import { type FichaLegacy, fichaLegacyDe, nombreDe } from "./permisos-legacy.js";
import { COOKIE, RENOVACION_MS } from "./sesiones.js";
import { RUTA_PASE } from "./suplantacion.js";
import { catalogoDe, huellaDe, retirarTokensDeDesactivada } from "./tokens.js";

/** La ruta de identificación de un token personal en la Lanzadera. */
export const RUTA_YO = "/api/token/yo";

/**
 * Las rutas públicas de la Lanzadera que admiten un token personal (método + patrón de Fastify; HEAD sigue a GET).
 * Además, la pregunta interna de la puerta (`GET RUTA_PASE`) se admite por separado en el hook. Cualquier otra ruta
 * (en especial confirmaciones de aprobación/rechazo, enlaces de acceso, tokens, suplantación, autenticación,
 * contraseña y avisos) se rechaza antes de llegar al manejador con `403 token_no_admitido`.
 */
export const RUTAS_TOKEN_LANZADERA: ReadonlySet<string> = new Set([
  `GET ${RUTA_YO}`,
  `GET ${RUTA_ORDENES}`,
  "GET /api/confirmaciones/:id",
  "GET /api/personas",
  "GET /api/admin/alta/opciones",
  "GET /api/admin/personas/:id/ficha",
  "GET /api/admin/personas/:id/datos",
  "GET /api/admin/personas/:id/permisos",
  "POST /api/admin/personas",
  "PUT /api/admin/personas/:id/datos",
  "PUT /api/admin/personas/:id/permisos/:idAplicacion",
  "DELETE /api/admin/personas/:id/permisos/:idAplicacion",
]);

/**
 * Los errores de un token: cada uno con su estado y su mensaje. La puerta dice lo mismo con los mismos textos
 * (`puerta.conf.template`): se cambian juntos. Un mensaje nunca lleva el valor del token.
 */
export const ERRORES_TOKEN = {
  token_necesario: [401, "Esta dirección solo admite un token personal."],
  token_mal_formado: [
    401,
    "El token no tiene la forma correcta. Envíelo entero, una sola vez, como «Authorization: Bearer dys_…».",
  ],
  token_con_sesion: [
    400,
    "No se puede enviar un token y una sesión de la web a la vez. Envíe solo uno.",
  ],
  token_desconocido: [
    401,
    "El token no existe o está mal copiado. Compruebe que lo ha copiado entero.",
  ],
  token_caducado: [401, "El token ha caducado. Cree otro en la Lanzadera."],
  token_retirado: [401, "El token se ha retirado. Cree otro en la Lanzadera."],
  token_sin_ambito: [
    403,
    "El token no tiene permiso para esto. Cree otro con los permisos que necesite.",
  ],
  token_no_admitido: [403, "Esta aplicación no admite tokens personales."],
  token_persona_no_admitida: [
    403,
    "Su persona ya no puede usar tokens personales. Consulte con quien administra la Lanzadera.",
  ],
  demasiados_intentos: [
    429,
    "Demasiados intentos con un token que no existe. Inténtelo de nuevo más tarde.",
  ],
} as const;

export type CodigoToken = keyof typeof ERRORES_TOKEN;

/** Fallos con un valor que no existe, por dirección y ventana (la misma que el inicio de sesión), antes del 429. */
export const MAX_DESCONOCIDOS = 20;

/** Cabeceras de la respuesta a la pregunta de la puerta: el error y, con 429, cuántos segundos esperar. */
export const CABECERA_ERROR = "x-puerta-token-codigo";
export const CABECERA_ESPERA = "x-puerta-token-espera";
/** La pone la Lanzadera solo al dar el pase de un token: una puerta que no la ve no lo deja pasar. */
export const CABECERA_ATENDIDO = "x-puerta-token";

const FORMA = new RegExp(`^Bearer ${PREFIJO_DYS}[A-Za-z0-9_-]{43}$`);
/** Todo lo que pretende ser un token, aunque esté mal escrito: no se deja seguir como si no estuviera. */
const PARECE_TOKEN = new RegExp(`^\\s*(?:bearer\\s+)?${PREFIJO_DYS}`, "i");

export type Credencial = { tipo: "ninguna" } | { tipo: "mal" } | { tipo: "token"; valor: string };

/**
 * Lo que trae la petición en `Authorization`. Solo es un token `Bearer dys_` y 43 caracteres, una sola vez; lo que se
 * le parece (otra grafía del esquema, espacios de más, un valor corto o con restos, la cabecera repetida) es `mal`. Las
 * credenciales de las máquinas de hoy, con otro formato, son `ninguna`: esta ruta no es suya.
 */
export function credencialDe(request: FastifyRequest): Credencial {
  const crudas: string[] = [];
  const cabeceras = request.raw.rawHeaders;
  for (let i = 0; i < cabeceras.length; i += 2) {
    if (cabeceras[i]?.toLowerCase() === "authorization") crudas.push(cabeceras[i + 1] ?? "");
  }
  if (!crudas.some((v) => PARECE_TOKEN.test(v))) return { tipo: "ninguna" };
  const [unica] = crudas;
  if (crudas.length !== 1 || unica === undefined || !FORMA.test(unica.trim())) {
    return { tipo: "mal" };
  }
  return { tipo: "token", valor: unica.trim().slice("Bearer ".length) };
}

declare module "fastify" {
  interface FastifyRequest {
    /** El valor del token personal de la petición, ya con la forma comprobada; `null` si no trae ninguno. */
    tokenValor: string | null;
  }
}

export type Rechazo = {
  ok: false;
  codigo: CodigoToken;
  /** Segundos que debe esperar, con `demasiados_intentos`. */
  espera?: number;
  /** El token, si existe: es lo único que se anota de él. */
  id?: number;
};

export type Comprobado = {
  ok: true;
  id: number;
  usuarioId: number;
  nombre: string;
  caducaEn: Date;
  ultimoUso: Date | null;
  ultimoUsoIp: string | null;
  correo: string;
  ficha: FichaLegacy;
  /** Los ámbitos que valen ahora: los del token, los que la persona puede dar hoy y los que la instalación no apaga. */
  ambitos: string[];
};

export type UsoTokens = {
  /** Con la lista de personas vacía, la función no existe: ningún token vale. */
  activo: boolean;
  aplicaciones: readonly AplicacionConToken[];
  versionMinima: string;
  /** Todo lo que se comprueba en cada petición con un token, en orden. Nunca lanza por un token malo. */
  comprobar(valor: string, ip: string): Promise<Comprobado | Rechazo>;
  /** Guarda el último uso, como mucho una vez cada tanto. Nunca hace fallar la petición ni alarga nada. */
  anotarUso(request: FastifyRequest, token: Comprobado): Promise<void>;
};

/** Responde con el error de un token. Con la pregunta de la puerta, siempre 401 y el error en cabeceras. */
export function responderError(
  request: FastifyRequest,
  reply: FastifyReply,
  { codigo, espera, id }: Pick<Rechazo, "codigo" | "espera" | "id">,
) {
  const [estado, mensaje] = ERRORES_TOKEN[codigo];
  // De un token solo se anota su identificador (y el motivo): nunca su valor ni su nombre.
  request.log.warn({ codigo, credencialId: id }, "token rechazado");
  reply.header("Cache-Control", "no-store");
  const puerta = request.routeOptions.url === RUTA_PASE;
  if (puerta) {
    reply.header(CABECERA_ERROR, codigo);
    if (espera !== undefined) reply.header(CABECERA_ESPERA, String(espera));
  }
  if (espera !== undefined) reply.header("Retry-After", String(espera));
  return reply.code(puerta ? 401 : estado).send({ codigo, error: mensaje });
}

/**
 * La credencial de la petición, antes que nada y para toda ruta, y lo que se comprueba de un token en cada una. Se
 * registra antes que cualquier ruta o plugin: sus hooks solo alcanzan lo que se registra después.
 *
 * - Un token con forma mala, o junto a la cookie de sesión, se rechaza: nunca se elige una de las dos credenciales ni
 *   se sigue como si no estuviera.
 * - Un token solo abre las rutas declaradas en `RUTAS_TOKEN_LANZADERA`. Cualquier otra ruta, también la que se añada
 *   mañana, lo rechaza aquí, sin mirar si existe: la respuesta no dice nada de él.
 * - Sin personas en `TOKENS_PERSONAS` todo token da el mismo error que uno desconocido.
 */
/**
 * Comprueba el token personal de la petición y exige administración global (y, si se indica, los ámbitos requeridos).
 * Si `anotar` no es `false`, anota el uso del token tras superar las comprobaciones. En caso de rechazo responde con el
 * error de token correspondiente y devuelve `null`.
 */
export async function requerirTokenAdmin(
  uso: UsoTokens | undefined,
  request: FastifyRequest,
  reply: FastifyReply,
  opciones?: {
    comprobarAmbitos?: (ambitos: readonly string[]) => boolean;
    anotar?: boolean;
  },
): Promise<Comprobado | null> {
  if (!uso || request.tokenValor == null) {
    await responderError(request, reply, { codigo: "token_no_admitido" });
    return null;
  }
  const token = await uso.comprobar(request.tokenValor, request.ip);
  if (!token.ok) {
    await responderError(request, reply, token);
    return null;
  }
  if (!token.ficha.esAdministrador) {
    await responderError(request, reply, { codigo: "token_sin_ambito", id: token.id });
    return null;
  }
  if (opciones?.comprobarAmbitos && !opciones.comprobarAmbitos(token.ambitos)) {
    await responderError(request, reply, { codigo: "token_sin_ambito", id: token.id });
    return null;
  }
  if (opciones?.anotar !== false) await uso.anotarUso(request, token);
  return token;
}

export function crearUsoTokens(
  app: FastifyInstance,
  { db, ahora }: Pick<AuthDeps, "db" | "ahora">,
  opciones: {
    personas: ReadonlySet<number>;
    apagadas: ReadonlySet<string>;
    aplicaciones: readonly AplicacionConToken[];
    versionMinima: string;
  },
): UsoTokens {
  const { personas, apagadas, aplicaciones, versionMinima } = opciones;
  const activo = personas.size > 0;
  const limite = crearLimiteIp(MAX_DESCONOCIDOS);
  app.decorateRequest("tokenValor", null);

  app.addHook("onRequest", async (request, reply) => {
    const credencial = credencialDe(request);
    if (credencial.tipo === "ninguna") return;
    if (credencial.tipo === "mal")
      return responderError(request, reply, { codigo: "token_mal_formado" });
    if (request.headers.cookie?.includes(COOKIE)) {
      return responderError(request, reply, { codigo: "token_con_sesion" });
    }
    const ruta = request.routeOptions.url;
    if (!activo) {
      // Sin la función, `/api/token/yo` no existe (404) y todo lo demás da el error de un valor desconocido.
      if (ruta === undefined) return;
      return responderError(request, reply, { codigo: "token_desconocido" });
    }
    const metodo = request.method === "HEAD" ? "GET" : request.method;
    const permitida =
      (metodo === "GET" && ruta === RUTA_PASE) ||
      (ruta !== undefined && RUTAS_TOKEN_LANZADERA.has(`${metodo} ${ruta}`));
    if (!permitida) {
      return responderError(request, reply, { codigo: "token_no_admitido" });
    }
    request.tokenValor = credencial.valor;
  });

  const rechazo = (codigo: CodigoToken, id?: number, espera?: number): Rechazo => ({
    ok: false,
    codigo,
    ...(id === undefined ? {} : { id }),
    ...(espera === undefined ? {} : { espera }),
  });

  return {
    activo,
    aplicaciones,
    versionMinima,

    async comprobar(valor, ip) {
      if (!activo) return rechazo("token_desconocido");
      const momento = ahora();
      const fila = await db
        .selectFrom("tokens_personales as t")
        .innerJoin("usuarios as u", "u.id", "t.usuario_id")
        .select([
          "t.id",
          "t.usuario_id",
          "t.nombre",
          "t.ambitos",
          "t.caduca_en",
          "t.retirado_en",
          "t.ultimo_uso",
          "t.ultimo_uso_ip",
          "u.email",
        ])
        .where("t.huella", "=", huellaDe(valor))
        .executeTakeFirst();
      if (!fila) {
        // Solo cuentan los valores que no existen: quien trae un token bueno nunca paga los fallos de otros.
        if (limite.superado(ip, momento.getTime())) {
          return rechazo("demasiados_intentos", undefined, VENTANA_INTENTOS_MS / 1000);
        }
        limite.anotar(ip, momento.getTime());
        return rechazo("token_desconocido");
      }
      if (fila.retirado_en !== null) return rechazo("token_retirado", fila.id);
      if (fila.caduca_en <= momento) return rechazo("token_caducado", fila.id);

      const ficha = await fichaLegacyDe(db, fila.email);
      if (!ficha) {
        // Access la ha desactivado o bloqueado (una sola fila, inactiva): sus tokens se retiran ahora, no esperan a
        // caducar. Sin fila o con varias no se sabe nada: no se retira nada y el token vale cuando la fila esté bien.
        const retirados = await retirarTokensDeDesactivada(
          db,
          fila.usuario_id,
          fila.email,
          momento,
        );
        return rechazo(retirados ? "token_retirado" : "token_persona_no_admitida", fila.id);
      }
      // Salir de la lista lo desactiva sin retirarlo: al volver, los vivos valen otra vez.
      if (!personas.has(ficha.id)) return rechazo("token_persona_no_admitida", fila.id);

      const posibles = new Set(ambitosDe(await catalogoDe(db, fila.email, apagadas), true));
      return {
        ok: true,
        id: fila.id,
        usuarioId: fila.usuario_id,
        nombre: fila.nombre,
        caducaEn: fila.caduca_en,
        ultimoUso: fila.ultimo_uso,
        ultimoUsoIp: fila.ultimo_uso_ip,
        correo: fila.email,
        ficha,
        ambitos: fila.ambitos.filter((a) => posibles.has(a)),
      };
    },

    async anotarUso(request, { id, usuarioId, nombre, ultimoUso, ultimoUsoIp }) {
      const momento = ahora();
      const ip = request.ip?.trim() || null;
      const lugarNuevo = ip !== null && ultimoUsoIp !== null && ultimoUsoIp !== ip;
      const primeraIp = ip !== null && ultimoUsoIp === null;
      const antesDe = new Date(momento.getTime() - RENOVACION_MS);
      if (!lugarNuevo && !primeraIp && ultimoUso && ultimoUso > antesDe) return;
      try {
        if (lugarNuevo) {
          // Actualización condicional: con peticiones simultáneas desde la nueva dirección solo una escribe el aviso.
          const actualizado = await db
            .updateTable("tokens_personales")
            .set({ ultimo_uso: momento, ultimo_uso_ip: ip })
            .where("id", "=", id)
            .where("ultimo_uso_ip", "is not", null)
            .where("ultimo_uso_ip", "<>", ip)
            .returning("id")
            .executeTakeFirst();
          if (actualizado) {
            await db
              .insertInto("avisos_usuario")
              .values({
                usuario_id: usuarioId,
                momento,
                texto: `Su token «${nombre}» se ha usado desde una dirección distinta a la anterior. Si no ha sido usted, retírelo desde «Mi cuenta · Tokens».`,
              })
              .execute();
          }
          return;
        }
        if (primeraIp) {
          await db
            .updateTable("tokens_personales")
            .set({ ultimo_uso: momento, ultimo_uso_ip: ip })
            .where("id", "=", id)
            .where("ultimo_uso_ip", "is", null)
            .execute();
          return;
        }
        await db
          .updateTable("tokens_personales")
          .set({ ultimo_uso: momento })
          .where("id", "=", id)
          // Si otra petición simultánea ya lo ha anotado, no se escribe otra vez.
          .where((eb) => eb.or([eb("ultimo_uso", "is", null), eb("ultimo_uso", "<=", antesDe)]))
          .execute();
      } catch (error) {
        request.log.warn({ err: error, credencialId: id }, "no se pudo anotar el último uso");
      }
    },
  };
}

type TokenYo = {
  version: 1;
  persona: { nombre: string };
  token: { nombre: string; caduca: string; ambitos: string[] };
  aplicaciones: { clave: string; nombre: string; base: string }[];
  versionMinima: string;
};

/** `GET /api/token/yo`: quién es el token y qué hay. Solo existe con la función encendida. */
export function registrarTokenYo(app: FastifyInstance, uso: UsoTokens): void {
  if (!uso.activo) return;
  app.get(RUTA_YO, async (request, reply): Promise<TokenYo | undefined> => {
    reply.header("Cache-Control", "no-store");
    if (request.tokenValor === null) {
      await responderError(request, reply, { codigo: "token_necesario" });
      return undefined;
    }
    const token = await uso.comprobar(request.tokenValor, request.ip);
    if (!token.ok) {
      await responderError(request, reply, token);
      return undefined;
    }
    await uso.anotarUso(request, token);
    return {
      version: 1,
      persona: { nombre: nombreDe(token.ficha) },
      token: { nombre: token.nombre, caduca: token.caducaEn.toISOString(), ambitos: token.ambitos },
      // Solo las que admiten tokens y donde este token tiene algo que hacer: si no, la CLI recibiría un 403.
      aplicaciones: uso.aplicaciones
        .filter((a) => token.ambitos.some((x) => x.startsWith(`${a.clave}.`)))
        .map(({ clave, nombre, base }) => ({ clave, nombre, base })),
      versionMinima: uso.versionMinima,
    };
  });
}
