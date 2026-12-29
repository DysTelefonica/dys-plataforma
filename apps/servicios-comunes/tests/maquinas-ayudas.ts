import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { StructuredLogger } from "@dys/registro";
import { verify } from "@node-rs/argon2";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { base64url, SignJWT } from "jose";
import type { Kysely } from "kysely";
import { altaCliente } from "../src/server/clientes.js";
import type { Database } from "../src/server/db.js";
import type { OpcionesLimite } from "../src/server/limite-token.js";
import type { Alcance } from "../src/shared/maquinas.js";
import { type Banco, crearBanco, type OpcionesBanco } from "./tablero-ayudas.js";

export const AHORA = "2026-12-15T10:00:00.000Z";
export const SECRETO_JWT = "secreto-jwt-solo-para-pruebas-0123456789-abcdef";
export const OTRO_SECRETO_JWT = "otro-secreto-jwt-solo-para-pruebas-0123456789";
export const SIN_SESION = { error: "Sesión no iniciada." };
export const NO_VALIDAS = { error: "Credenciales de cliente no válidas." };

/** Límites que no estorban: las pruebas que miden el límite pasan los suyos. */
export const LIMITES_HOLGADOS: OpcionesLimite = {
  ip: { max: 100_000, ventanaMs: 60_000 },
  cliente: { max: 100_000, ventanaMs: 60_000 },
  trabajoIp: { max: 100_000, ventanaMs: 60_000 },
  confianzaMs: 1_800_000,
  maxClaves: 1_000,
};

export type Cliente = { id: string; nombre: string; secreto: string; token: string };

/** Cuenta cuántas veces se verifica un secreto y con qué hash, sin cambiar el resultado. */
export function contador() {
  const hashes: string[] = [];
  return {
    hashes,
    verificar: async (hashDelSecreto: string, secreto: string) => {
      hashes.push(hashDelSecreto);
      return verify(hashDelSecreto, secreto);
    },
    reiniciar: () => {
      hashes.length = 0;
    },
  };
}

export type OpcionesBancoMaquinas = {
  logger?: StructuredLogger;
  limites?: OpcionesLimite;
  verificar?: (hashDelSecreto: string, secreto: string) => Promise<boolean>;
  /** Sin DESARROLLO_JWT_SECRET: la entrada de máquinas apagada. */
  sinSecreto?: boolean;
  env?: Record<string, string>;
  aplicaciones?: OpcionesBanco["aplicaciones"];
  carpetaCatalogos?: string;
  almacen?: PuertoAlmacenAnexos;
};

/** El banco del tablero con la entrada de máquinas encendida y un reloj que la prueba mueve. */
export async function abrirBanco(
  bd: BdTemporal<Kysely<Database>>,
  opciones: OpcionesBancoMaquinas = {},
) {
  const reloj = { actual: new Date(AHORA) };
  const ahora = () => reloj.actual;
  const { banco, cerrar } = await crearBanco(bd, {
    ahora,
    ...(opciones.aplicaciones && { aplicaciones: opciones.aplicaciones }),
    ...(opciones.logger && { logger: opciones.logger }),
    ...(opciones.carpetaCatalogos && { carpetaCatalogos: opciones.carpetaCatalogos }),
    ...(opciones.almacen && { almacen: opciones.almacen }),
    env: {
      ...(!opciones.sinSecreto && { DESARROLLO_JWT_SECRET: SECRETO_JWT }),
      ...opciones.env,
    },
    maquinas: {
      limites: opciones.limites ?? LIMITES_HOLGADOS,
      ...(opciones.verificar && { verificar: opciones.verificar }),
    },
  });
  const { app } = banco;

  const pedirToken = (clientId: string, secreto: string, ip?: string) =>
    app.inject({
      method: "POST",
      url: "/api/token",
      payload: { client_id: clientId, client_secret: secreto },
      ...(ip && { remoteAddress: ip }),
    });

  async function darDeAlta(
    id: string,
    alcances: Alcance[],
    nombre = `Cliente ${id}`,
  ): Promise<Cliente> {
    const { secreto } = await altaCliente(bd.db, ahora, {
      clientId: id,
      nombre,
      alcances,
      ...(alcances.includes("administrar") && { autorizadoPor: "Propietario" }),
    });
    const res = await pedirToken(id, secreto);
    if (res.statusCode !== 200) throw new Error(`token: ${res.statusCode} ${res.body}`);
    return { id, nombre, secreto, token: res.json().access_token };
  }

  /** Una petición con Bearer (o sin él si `token` es `undefined`). */
  const api = (
    token: string | undefined,
    metodo: "GET" | "POST" | "PATCH" | "PUT",
    url: string,
    cuerpo?: object | Buffer,
    cabeceras: Record<string, string> = {},
  ): Promise<LightMyRequestResponse> =>
    app.inject({
      method: metodo,
      url,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...cabeceras },
      ...(cuerpo && { payload: cuerpo }),
    });

  return { banco, cerrar, reloj, ahora, pedirToken, darDeAlta, api };
}

export type Abierto = Awaited<ReturnType<typeof abrirBanco>>;

const segundos = (fecha: string | Date) => Math.floor(new Date(fecha).getTime() / 1000);

export type Extra = {
  alg?: string;
  clave?: string;
  iss?: string;
  aud?: string;
  sub?: string;
  scope?: string | string[] | null;
  sv?: number | null;
  exp?: number;
  iat?: number;
  nbf?: number;
  sinExp?: boolean;
  sinIat?: boolean;
};

/** Un token firmado a mano, para probar lo que el servidor debe rechazar. */
export function forjar(sub: string, extra: Extra = {}): Promise<string> {
  const iat = extra.iat ?? segundos(AHORA);
  const carga: Record<string, unknown> = {};
  if (extra.scope !== null) carga.scope = extra.scope ?? "leer actualizar administrar";
  if (extra.sv !== null) carga.sv = extra.sv ?? 1;
  const jwt = new SignJWT(carga)
    .setProtectedHeader({ alg: extra.alg ?? "HS256" })
    .setIssuer(extra.iss ?? "servicios-comunes")
    .setAudience(extra.aud ?? "servicios-comunes/maquinas")
    .setSubject(extra.sub ?? sub);
  if (!extra.sinIat) jwt.setIssuedAt(iat);
  if (!extra.sinExp) jwt.setExpirationTime(extra.exp ?? iat + 900);
  if (extra.nbf !== undefined) jwt.setNotBefore(extra.nbf);
  return jwt.sign(new TextEncoder().encode(extra.clave ?? SECRETO_JWT));
}

/** `alg: none` no se puede firmar con jose: se monta a mano. */
export function sinFirma(sub: string): string {
  const iat = segundos(AHORA);
  const cabecera = base64url.encode(JSON.stringify({ alg: "none", typ: "JWT" }));
  const cuerpo = base64url.encode(
    JSON.stringify({
      iss: "servicios-comunes",
      aud: "servicios-comunes/maquinas",
      sub,
      scope: "leer actualizar administrar",
      sv: 1,
      iat,
      exp: iat + 900,
    }),
  );
  return `${cabecera}.${cuerpo}.`;
}

/** Todas las tareas con su detalle, para comprobar que un rechazo no cambia nada. */
export async function foto(b: Banco): Promise<string> {
  const lista = (await b.pedir("admin", "GET", "/api/tareas")).json() as { id: number }[];
  const detalles = await Promise.all(
    lista.map(async (t) => (await b.pedir("admin", "GET", `/api/tareas/${t.id}`)).json()),
  );
  return JSON.stringify(detalles);
}

/** Una petición real con cabeceras crudas (nombre, valor, …): `inject` no deja repetir una cabecera. */
export async function peticionCruda(
  app: FastifyInstance,
  url: string,
  cabeceras: string[],
): Promise<{ status: number; cuerpo: string }> {
  if (!app.server.listening) await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  return new Promise((resolver, rechazar) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: url,
        agent: false, // sin keep-alive: no queda ningún socket abierto al cerrar la aplicación
        headers: ["Host", "127.0.0.1", "Connection", "close", ...cabeceras],
      },
      (res) => {
        let cuerpo = "";
        res.on("data", (d) => {
          cuerpo += d;
        });
        res.on("end", () => resolver({ status: res.statusCode ?? 0, cuerpo }));
      },
    );
    req.on("error", rechazar);
    req.end();
  });
}

/** Cada método y ruta registrados en el servidor, tal como los imprime Fastify. */
export function rutasDelServidor(app: FastifyInstance): string[] {
  // Fastify dibuja las rutas como un árbol: cada nivel sangra cuatro columnas y añade su trozo de ruta.
  const rutas: string[] = [];
  const trozos: string[] = [];
  for (const linea of app.printRoutes({ commonPrefix: false }).split("\n")) {
    const m = /^([│ ]*)[├└]── (\S+)(?: \(([A-Z, ]+)\))?$/.exec(linea);
    if (!m) continue;
    const nivel = (m[1] as string).length / 4;
    trozos[nivel] = m[2] as string;
    const ruta = trozos.slice(0, nivel + 1).join("");
    for (const metodo of (m[3] ?? "").split(",").map((s) => s.trim())) {
      if (metodo && metodo !== "HEAD" && metodo !== "OPTIONS") rutas.push(`${metodo} ${ruta}`);
    }
  }
  return rutas;
}
