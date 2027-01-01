import { existsSync } from "node:fs";
import { join } from "node:path";
import { type AjustesCorreo, leerAjustesCorreo } from "@dys/correos";
import { exigirMismoOrigen } from "@dys/identidad/origen";
import {
  createFastifyLogger,
  createLogger,
  cuerpoErrorInterno,
  leerCuerpoRechazado,
  registerObservability,
  type StructuredLogger,
  sinDirecciones,
  type UserLogContext,
} from "@dys/registro";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyPluginAsync, LogController } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import {
  APLICACIONES_CON_TOKEN,
  type AplicacionConToken,
  validarAplicacionesConToken,
} from "./aplicaciones-con-token.js";
import { crearBloqueoPorDireccion, crearLimiteIp, type Entorno, registrarAuth } from "./auth.js";
import { registrarAvisoDeErrores } from "./aviso-errores.js";
import { registrarConfirmaciones } from "./confirmaciones.js";
import { registrarContrasena } from "./contrasena.js";
import type { Database } from "./db.js";
import type { ConfigEnlaceCorreo } from "./enlace-correo.js";
import { registrarOrdenes } from "./ordenes.js";
import { registrarPase } from "./pase.js";
import type { ClavesPase } from "./pase-claves.js";
import type { ProveedorResumen } from "./resumen.js";
import { resumenSintetico } from "./resumen-sintetico.js";
import { registrarAplicacionesAdmin } from "./rutas-aplicaciones.js";
import { registrarAvisos } from "./rutas-avisos.js";
import { registrarFicha } from "./rutas-ficha.js";
import { registrarMarco } from "./rutas-marco.js";
import { registrarOlvido } from "./rutas-olvido.js";
import { registrarPersonas } from "./rutas-personas.js";
import { registrarPersonasAccess } from "./rutas-personas-access.js";
import { registrarResumen } from "./rutas-resumen.js";
import { registrarSuplantacion } from "./rutas-suplantacion.js";
import { registrarTokens } from "./rutas-tokens.js";
import { PLAZOS_POR_DEFECTO, type PlazosSesion } from "./sesiones.js";
import { type Identidad, registrarControlSuplantacion } from "./suplantacion.js";
import { crearUsoTokens, registrarTokenYo } from "./uso-tokens.js";

export type AppOptions = {
  commit: string;
  /** Conexión a la BD; la app la cierra al cerrarse. */
  db: Kysely<Database>;
  sessionSecret: string;
  /** Directorio con la SPA compilada. Si se omite, no se sirve. */
  webRoot?: string;
  resumen?: ProveedorResumen;
  ahora?: () => Date;
  /** Proxies de confianza para X-Forwarded-*; por defecto ninguno. */
  trustProxy?: boolean | number | string[];
  /** Exige el atributo `Secure` en la cookie de sesión aunque no llegue HTTPS ni `TRUST_PROXY`. */
  cookieSegura?: boolean;
  /** Por defecto, ninguna aplicación tiene versión web y no es un entorno de pruebas. */
  entorno?: Entorno;
  /** Por defecto, 60 minutos sin actividad y 8 horas como máximo. */
  plazosSesion?: PlazosSesion;
  /** Cuántos días vale la contraseña de la web; sin él, no caduca. */
  contrasenaCaducaDias?: number;
  /** Cómo se envían los correos. Por defecto, en pruebas: a nadie que no sea quien los provoca. */
  correo?: AjustesCorreo;
  /** Con él, la función de enviar por correo el enlace de acceso está encendida; sin él, no existe. */
  enlaceCorreo?: ConfigEnlaceCorreo;
  /** A quién se avisa por correo de un error inesperado (una o varias direcciones con «;»); sin él, no se avisa. */
  correoErrores?: string;
  /** El dominio que se exige al correo de una persona nueva, en minúsculas y sin arroba; sin él, no se comprueba. */
  dominioCorreo?: string;
  /** Claves para firmar el pase de las aplicaciones; sin ellas no se dan pases. */
  clavesPase?: ClavesPase;
  /** Quién puede tener tokens personales (identificadores de `tbusuariosaplicaciones`). Sin nadie, la función no existe. */
  tokensPersonas?: readonly number[];
  /** Partes de ámbitos (`aplicacion.parte`) que esta instalación apaga: salen con «Todavía no» y se rechazan. */
  tokensAmbitosApagados?: readonly string[];
  /** Aplicaciones que admiten tokens. Por defecto, la lista del código, que hoy está vacía; las pruebas pasan la suya. */
  aplicacionesConToken?: readonly AplicacionConToken[];
  /** La versión mínima de la CLI que dice `/api/token/yo`; sin ella, `0.0.0`. */
  tokensVersionMinima?: string;
  /** Plugins extra, registrados tras el control de suplantación. Hoy solo los usan las pruebas. */
  plugins?: FastifyPluginAsync[];
  /** Registro estructurado de `@dys/registro`; por defecto, a la salida estándar y desactivado en las pruebas. Las pruebas del registro lo capturan con él. */
  logger?: StructuredLogger;
  /** Marca ISO del último despliegue de la imagen; sin definir en desarrollo local. */
  despliegue?: string;
};

/** Solo el id numérico de la cuenta: nunca correo ni nombre. Durante una suplantación, el sujeto y, aparte, el actor. */
function usuarioDeRegistro(identidad: Identidad): UserLogContext {
  const usuario: UserLogContext = { id: String(identidad.efectivoId) };
  if (identidad.suplantacion) {
    usuario.actor_id = String(identidad.actorId);
    usuario.impersonation_mode = identidad.suplantacion.modo;
  }
  return usuario;
}

export async function buildApp({
  commit,
  despliegue,
  db,
  sessionSecret,
  webRoot,
  resumen = resumenSintetico,
  ahora = () => new Date(),
  trustProxy = false,
  cookieSegura = false,
  entorno = { aplicacionesWeb: new Map(), entornoPruebas: false },
  plazosSesion = PLAZOS_POR_DEFECTO,
  contrasenaCaducaDias,
  correo = leerAjustesCorreo({}),
  enlaceCorreo,
  correoErrores,
  dominioCorreo,
  clavesPase,
  tokensPersonas = [],
  tokensAmbitosApagados = [],
  aplicacionesConToken = APLICACIONES_CON_TOKEN,
  tokensVersionMinima = "0.0.0",
  plugins = [],
  logger = createLogger({
    serviceName: "lanzadera-web",
    environment: process.env.NODE_ENV === "production" ? "pro" : "dev",
    version: commit,
    enabled: process.env.NODE_ENV !== "test",
  }),
}: AppOptions): Promise<FastifyInstance> {
  // Con un proxy de confianza (TRUST_PROXY), X-Forwarded-Proto decide si la cookie es Secure.
  const app = Fastify({
    // `request.log` va al registro estructurado; `request.start` y `request.end` los emite `registerObservability`.
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
    trustProxy:
      typeof trustProxy === "number" ? (_direccion, salto) => salto < trustProxy : trustProxy,
  });
  // El trabajo que sigue a una respuesta (los correos de «He olvidado mi contraseña» y de los errores) termina antes de cerrar la base.
  const trabajos = new Set<Promise<void>>();
  app.addHook("onClose", async () => {
    await Promise.allSettled([...trabajos]);
    await db.destroy();
  });

  // Antes que cualquier otro hook: el contexto de correlación tiene que envolver la resolución de la identidad.
  registerObservability(app, logger, {
    userFromRequest: (request) =>
      request.identidad ? usuarioDeRegistro(request.identidad) : undefined,
  });

  // Solo es un rechazo el error que trae su propio 4xx, que Fastify contesta como siempre. De lo demás, el detalle va
  // únicamente al registro (`registerObservability`): el mensaje de PostgreSQL lleva valores de las filas.
  app.setErrorHandler((error, _request, reply) => {
    const estado = (error as { statusCode?: number } | null)?.statusCode;
    if (estado !== undefined && estado >= 400 && estado < 500) return reply.send(error);
    return reply.code(500).send(cuerpoErrorInterno(reply));
  });

  if (correoErrores) {
    registrarAvisoDeErrores(
      app,
      { db, ahora, correo: { ajustes: correo, log: logger } },
      correoErrores,
      trabajos,
    );
  }

  leerCuerpoRechazado(app);
  await app.register(fastifyCookie, { secret: sessionSecret });

  const deps = {
    db,
    ahora,
    plazos: plazosSesion,
    contrasenaCaducaDias,
    correo: { ajustes: correo, log: logger },
    cookieSegura,
    dominioCorreo,
  };
  const conTokens = new Set(tokensPersonas);
  // La credencial de token se mira antes que nada, también antes que la regla de mismo origen: una escritura con token
  // y sin Origin recibe el error del token (que no es de navegador), no el del origen. Sin token, la regla no cambia.
  const usoTokens = crearUsoTokens(app, deps, {
    personas: conTokens,
    apagadas: new Set(tokensAmbitosApagados),
    aplicaciones: validarAplicacionesConToken(aplicacionesConToken),
    versionMinima: tokensVersionMinima,
  });

  // Las demás aplicaciones viven en subdominios del mismo sitio, y SameSite no las distingue: una escritura que el
  // navegador declara de otro origen se rechaza. Sin `Sec-Fetch-Site`, `Origin` tiene que ser el de la petición; sin
  // ninguna de las dos, tampoco se admite. Con un token personal sin cookie (la puerta y `uso-tokens` rechazan un token
  // junto a la cookie de sesión), no es una sesión de navegador y se omite esta comprobación. Va antes de todo lo que
  // escribe: un rechazo no deja rastro en la base.
  app.addHook("onRequest", async (request, reply) =>
    request.tokenValor !== null && request.headers.cookie === undefined
      ? undefined
      : exigirMismoOrigen(request, reply),
  );

  // El control de suplantación va antes que cualquier ruta o plugin: sus hooks solo alcanzan lo registrado después.
  registrarControlSuplantacion(app, deps);

  app.get(
    "/api/healthz",
    async (): Promise<Health> => ({
      status: "ok",
      commit,
      ...(despliegue ? { despliegue } : {}),
    }),
  );
  // Los fallos por IP son los mismos para el login y para el uso de un enlace de acceso.
  const limite = crearLimiteIp();
  const bloqueo = crearBloqueoPorDireccion();
  registrarAuth(app, deps, entorno, limite, bloqueo, conTokens);
  registrarOlvido(app, deps, enlaceCorreo, trabajos);
  registrarPersonas(app, deps, limite, bloqueo, enlaceCorreo, usoTokens);
  registrarFicha(app, deps, usoTokens);
  registrarPersonasAccess(app, deps);
  registrarAplicacionesAdmin(app, deps, entorno);
  registrarContrasena(app, deps, limite, bloqueo);
  registrarSuplantacion(app, deps, usoTokens);
  registrarTokens(app, deps, limite, bloqueo, conTokens, new Set(tokensAmbitosApagados));
  registrarConfirmaciones(app, deps, usoTokens);
  registrarOrdenes(app, usoTokens);
  registrarTokenYo(app, usoTokens);
  if (clavesPase) registrarPase(app, deps, clavesPase, usoTokens);
  registrarAvisos(app, deps);
  registrarMarco(app, deps, entorno);
  registrarResumen(app, deps, resumen);
  for (const plugin of plugins) await app.register(plugin);

  if (webRoot && existsSync(join(webRoot, "index.html"))) {
    await app.register(fastifyStatic, { root: webRoot });
    // El enlace de acceso viaja en el fragmento de esta página: nunca debe salir como Referer ni quedar en caché.
    app.get("/acceso", (_request, reply) =>
      reply
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .sendFile("index.html", { cacheControl: false }),
    );
    app.setNotFoundHandler((request, reply) => {
      if (request.method === "GET" && !request.url.startsWith("/api/")) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "Not Found" });
    });
  }

  return app;
}
