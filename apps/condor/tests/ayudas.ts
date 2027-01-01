import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { NINGUN_PERMISO, type PermisosAplicacion } from "@dys/identidad";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

export const CABECERA_PASE = "x-lanzadera-pase";

export type Claves = { privateKey: CryptoKey; jwks: { keys: JWK[] } };

/** Ephemeral EC P-256 keypair generated per test; no keys are stored in the repository. */
export async function crearClaves(): Promise<Claves> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publica: JWK = {
    ...(await exportJWK(publicKey)),
    kid: "clave-1",
    alg: "ES256",
    use: "sig",
  };
  return { privateKey, jwks: { keys: [publica] } };
}

/** Valid v1 Lanzadera pass for Condor (`IDAplicacion = 23`); `cambios` overrides or adds claims. */
export function firmarPase(
  claves: Claves,
  permisos: Partial<PermisosAplicacion> = { EsUsuarioTecnico: true },
  cambios: Record<string, unknown> = {},
): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  return new SignJWT({
    v: 1,
    iss: "lanzadera",
    aud: "condor",
    iat: ahora,
    exp: ahora + 60,
    jti: randomBytes(8).toString("hex"),
    sub: "42",
    correo: "prueba01@example.invalid",
    usuario_red: null,
    nombre: "Persona Prueba01",
    admin_general: false,
    permisos: { ...NINGUN_PERMISO, ...permisos },
    ...cambios,
  })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "clave-1" })
    .sign(claves.privateKey);
}

type HojaLeida = {
  name: string;
  rowCount: number;
  columnCount: number;
  getCell: (fila: number, columna: number) => { value: unknown };
};
type LibroLeido = {
  xlsx: { load: (bytes: Buffer) => Promise<unknown> };
  worksheets: HojaLeida[];
};

/** Name and cells of the only sheet of an `.xlsx`. Its reader is the one that `@dys/excel` already has. */
export async function leerLibro(bytes: Buffer): Promise<{ hoja: string; filas: unknown[][] }> {
  const desdeExcel = createRequire(
    join(import.meta.dirname, "../node_modules/@dys/excel/index.js"),
  );
  const { Workbook } = desdeExcel("exceljs") as { Workbook: new () => LibroLeido };
  const libro = new Workbook();
  await libro.xlsx.load(bytes);
  const [hoja, ...otras] = libro.worksheets;
  if (!hoja || otras.length > 0) throw new Error("The workbook does not have exactly one sheet.");
  const filas = Array.from({ length: hoja.rowCount }, (_, f) =>
    Array.from({ length: hoja.columnCount }, (_, c) => hoja.getCell(f + 1, c + 1).value),
  );
  return { hoja: hoja.name, filas };
}
