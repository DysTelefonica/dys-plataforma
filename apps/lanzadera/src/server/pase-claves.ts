import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CryptoKey,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
  jwtVerify,
  SignJWT,
} from "jose";

/*
 * Claves con las que se firma el pase. Viven en una carpeta de la máquina, fuera del repositorio y de la imagen:
 * - `firma.json`: la privada con la que se firma;
 * - `firma-siguiente.json`: la privada nueva, solo mientras se rota;
 * - `jwks.json`: las públicas que aceptan las aplicaciones. Es lo único que sale de la carpeta.
 * Ningún mensaje de error lleva material de clave.
 */
const FIRMA = "firma.json";
const SIGUIENTE = "firma-siguiente.json";
const JWKS = "jwks.json";

export type ClavesPase = { kid: string; privada: CryptoKey };

export class ErrorDeClaves extends Error {}

const soloPublica = ({ kty, crv, x, y, kid }: JWK): JWK => ({
  ...{ kty, crv, x, y, kid },
  alg: "ES256",
  use: "sig",
});

/** Escribe entero o nada: un corte a medias no deja un fichero roto. */
function escribir(carpeta: string, nombre: string, datos: unknown, mode: number): void {
  const temporal = join(carpeta, `.${nombre}.${randomBytes(6).toString("hex")}`);
  writeFileSync(temporal, `${JSON.stringify(datos, null, 2)}\n`, { mode, flag: "wx" });
  renameSync(temporal, join(carpeta, nombre));
}

function leer<T>(carpeta: string, nombre: string): T {
  try {
    return JSON.parse(readFileSync(join(carpeta, nombre), "utf8")) as T;
  } catch {
    throw new ErrorDeClaves(`No se puede leer ${nombre} en la carpeta de claves.`);
  }
}

const existe = (carpeta: string, nombre: string) => existsSync(join(carpeta, nombre));

async function nueva(): Promise<JWK & { kid: string }> {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = await exportJWK(privateKey);
  return { ...jwk, kid: await calculateJwkThumbprint(jwk) };
}

/** Primera clave de una instalación. Se niega si ya hay una. */
export async function crearClaves(carpeta: string): Promise<string> {
  if (existe(carpeta, FIRMA)) throw new ErrorDeClaves("Ya hay una clave: no se cambia nada.");
  const clave = await nueva();
  escribir(carpeta, JWKS, { keys: [soloPublica(clave)] }, 0o644);
  escribir(carpeta, FIRMA, clave, 0o600);
  return clave.kid;
}

/** Paso 1 de la rotación: crea la siguiente y añade su pública. Se sigue firmando con la actual. */
export async function prepararClaves(carpeta: string): Promise<string> {
  const actual = leer<JWK>(carpeta, FIRMA);
  if (existe(carpeta, SIGUIENTE)) throw new ErrorDeClaves("Ya hay una clave preparada.");
  const clave = await nueva();
  // Primero la pública: si se corta aquí, repetir el paso lo arregla.
  escribir(carpeta, JWKS, { keys: [soloPublica(actual), soloPublica(clave)] }, 0o644);
  escribir(carpeta, SIGUIENTE, clave, 0o600);
  return clave.kid;
}

/** Paso 2: la siguiente pasa a ser la de firma. Las aplicaciones siguen aceptando las dos. */
export function activarClaves(carpeta: string): string {
  if (!existe(carpeta, SIGUIENTE)) throw new ErrorDeClaves("No hay ninguna clave preparada.");
  const { kid = "" } = leer<JWK>(carpeta, SIGUIENTE);
  renameSync(join(carpeta, SIGUIENTE), join(carpeta, FIRMA));
  return kid;
}

/** Paso 3: las aplicaciones dejan de aceptar la anterior. */
export function retirarClaves(carpeta: string): string {
  if (existe(carpeta, SIGUIENTE)) {
    throw new ErrorDeClaves("Hay una clave preparada sin activar: actívela antes.");
  }
  const actual = leer<JWK>(carpeta, FIRMA);
  escribir(carpeta, JWKS, { keys: [soloPublica(actual)] }, 0o644);
  return actual.kid ?? "";
}

/**
 * Lee la clave de firma y comprueba, firmando, que las aplicaciones la aceptarán: que es ES256 y que su pública
 * está en `jwks.json`. Si no, lanza, y la Lanzadera no arranca.
 */
export async function cargarClaves(carpeta: string): Promise<ClavesPase> {
  const jwk = leer<JWK>(carpeta, FIRMA);
  const { keys } = leer<{ keys?: JWK[] }>(carpeta, JWKS);
  const publica = Array.isArray(keys) ? keys.find((k) => k.kid === jwk.kid) : undefined;
  if (!jwk.kid || !publica) {
    throw new ErrorDeClaves("La clave de firma del pase no está en jwks.json.");
  }
  try {
    const privada = (await importJWK(jwk, "ES256")) as CryptoKey;
    const prueba = await new SignJWT({}).setProtectedHeader({ alg: "ES256" }).sign(privada);
    await jwtVerify(prueba, await importJWK(publica, "ES256"), { algorithms: ["ES256"] });
    return { kid: jwk.kid, privada };
  } catch {
    throw new ErrorDeClaves("La clave de firma del pase no es válida o no es la de jwks.json.");
  }
}
