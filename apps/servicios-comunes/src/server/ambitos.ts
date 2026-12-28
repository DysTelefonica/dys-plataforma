import { esApi } from "@dys/identidad";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { RUTA_TOKEN } from "../shared/maquinas.js";
import type { Nivel, Orden } from "../shared/ordenes.js";
import type { TokenIdentidad } from "./identidad.js";

/*
 * Lo que un token personal puede hacer en el tablero: sus ámbitos Y lo que puede la persona. Esto es la parte del
 * token; la de la persona la deciden las rutas, como siempre. El ámbito de cada ruta sale de la declaración de órdenes
 * (`ordenes.ts`: método y ruta → parte y nivel), no de una segunda lista.
 */

/** Cómo se llama esta aplicación en los ámbitos, que se escriben `tablero.<parte>:<nivel>`. */
export const APLICACION_DE_AMBITOS = "tablero";

export const ambitoDe = (parte: string, nivel: Nivel): string =>
  `${APLICACION_DE_AMBITOS}.${parte}:${nivel}`;

/** Si el token tiene el ámbito: `cambiar` incluye `leer`. */
export const tieneAmbito = (token: Pick<TokenIdentidad, "ambitos">, parte: string, nivel: Nivel) =>
  token.ambitos.includes(ambitoDe(parte, "cambiar")) ||
  (nivel === "leer" && token.ambitos.includes(ambitoDe(parte, "leer")));

/** Si un token puede hacer la orden ahora: con su ámbito y sin ser de las que piden la confirmación expresa de la persona. */
export const puedeConToken = (
  token: Pick<TokenIdentidad, "ambitos">,
  orden: Pick<Orden, "parte" | "nivel" | "confirmacionFuerte">,
): boolean => !orden.confirmacionFuerte && tieneAmbito(token, orden.parte, orden.nivel);

const SIN_ORDEN = "Esta operación no se puede hacer con un token.";
const SIN_CONFIRMACION =
  "Esta operación pide su confirmación expresa y todavía no se puede dar con un token: hágala desde el navegador.";

/** Lo que no necesita ningún ámbito: dónde está uno y las dos rutas de lectura que sirven para saber qué se puede hacer. */
const LIBRES: ReadonlySet<string> = new Set([
  "GET /api/ordenes",
  "GET /api/me",
  // Públicas, sin datos de nadie: no dependen de la identidad.
  "GET /api/healthz",
  `POST ${RUTA_TOKEN}`,
]);

type Rechazo = { error: string; codigo: string; ambito?: string };

/** Lo que falta para que el token haga todas estas órdenes, o `undefined` si puede. Lo delicado se niega siempre. */
function rechazoDe(token: TokenIdentidad, ordenes: readonly Orden[]): Rechazo | undefined {
  if (ordenes.some((o) => o.confirmacionFuerte)) {
    return { error: SIN_CONFIRMACION, codigo: "confirmacion_no_disponible" };
  }
  const falta = ordenes.find((o) => !tieneAmbito(token, o.parte, o.nivel));
  if (!falta) return undefined;
  const ambito = ambitoDe(falta.parte, falta.nivel);
  return {
    error: `El token no tiene el ámbito ${ambito}, que esta operación necesita.`,
    codigo: "token_sin_ambito",
    ambito,
  };
}

const valoresDe = (orden: Orden, nombre: string) =>
  orden.datos.find((d) => d.donde === "cuerpo" && d.nombre === nombre)?.limites.valores;

/**
 * Los datos del cuerpo que distinguen unas órdenes de otras en una misma ruta: los que tienen valores cerrados y no son
 * los mismos en todas (el movimiento libre: «Aprobadas» y «Rechazadas» son de una orden y el resto de la otra).
 */
function discriminantes(ordenes: readonly Orden[]): string[] {
  const nombres = new Set(
    ordenes.flatMap((o) =>
      o.datos.filter((d) => d.donde === "cuerpo" && d.limites.valores).map((d) => d.nombre),
    ),
  );
  return [...nombres].filter(
    (n) => new Set(ordenes.map((o) => JSON.stringify(valoresDe(o, n)))).size > 1,
  );
}

/**
 * Las órdenes de una ruta que valen para este cuerpo. Con un cuerpo que no encaja en ninguna, las que no son delicadas
 * (el ámbito de la ruta sigue haciendo falta y la validación de la ruta dará su 400); y si todas fueran delicadas, todas.
 */
function segunCuerpo(
  ordenes: readonly Orden[],
  claves: readonly string[],
  cuerpo: unknown,
): readonly Orden[] {
  const dado =
    cuerpo !== null && typeof cuerpo === "object" && !Array.isArray(cuerpo)
      ? (cuerpo as Record<string, unknown>)
      : {};
  const valen = ordenes.filter((o) =>
    claves.every((n) => {
      const v = dado[n];
      return typeof v === "string" && (valoresDe(o, n)?.includes(v) ?? false);
    }),
  );
  if (valen.length > 0) return valen;
  const sinDelicadas = ordenes.filter((o) => !o.confirmacionFuerte);
  return sinDelicadas.length > 0 ? sinDelicadas : ordenes;
}

/**
 * Con el pase de un token, en toda ruta de `/api`: sin orden declarada, 403; sin el ámbito de su orden, 403 con
 * `token_sin_ambito` y cuál falta; y lo delicado, 403 con `confirmacion_no_disponible`. Se decide antes de mirar la tarea,
 * así que la negación es la misma exista o no. Una ruta con varias órdenes (el movimiento libre) se decide con el cuerpo,
 * ya leído, pero también antes de tocar nada. Va después del acceso: sin pase de token no hace nada.
 */
export function registrarAmbitos(app: FastifyInstance, ordenes: readonly Orden[]): void {
  const porRuta = new Map<string, Orden[]>();
  for (const o of ordenes) {
    const clave = `${o.metodo} ${o.ruta}`;
    porRuta.set(clave, [...(porRuta.get(clave) ?? []), o]);
  }
  const claves = new Map([...porRuta].map(([ruta, de]) => [ruta, discriminantes(de)]));

  /** El token de la petición, y las órdenes de su ruta; `undefined` si no hay nada que comprobar. */
  const alcance = (request: FastifyRequest) => {
    const token = request.identidad?.token;
    if (!token || !esApi(request)) return undefined;
    // HEAD hace lo que su GET.
    const ruta = `${request.method === "HEAD" ? "GET" : request.method} ${request.routeOptions.url ?? ""}`;
    if (LIBRES.has(ruta)) return undefined;
    return { token, ruta, declaradas: porRuta.get(ruta) };
  };
  const negar = (reply: FastifyReply, rechazo: Rechazo | undefined) =>
    rechazo ? reply.code(403).send(rechazo) : undefined;

  app.addHook("onRequest", async (request, reply) => {
    const a = alcance(request);
    if (!a) return;
    // Sin orden: se niega, también las rutas que no existen (no cuenta qué hay).
    if (!a.declaradas) return reply.code(403).send({ error: SIN_ORDEN });
    // Varias órdenes en la ruta: depende del cuerpo, y se decide al leerlo.
    if (a.declaradas.length > 1) return;
    return negar(reply, rechazoDe(a.token, a.declaradas));
  });

  app.addHook("preValidation", async (request, reply) => {
    const a = alcance(request);
    if (!a?.declaradas || a.declaradas.length < 2) return;
    const elegidas = segunCuerpo(a.declaradas, claves.get(a.ruta) ?? [], request.body);
    return negar(reply, rechazoDe(a.token, elegidas));
  });
}
