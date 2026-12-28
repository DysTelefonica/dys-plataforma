import type { LogFields } from "@dys/registro";

/** Las clases de error de PostgreSQL empiezan por dos dígitos o por una de estas cuatro; un código del sistema (`EPIPE`) no. */
const CODIGO = /^(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}$/;

/** El código de error de PostgreSQL (`55P03`, `42501`…) si el error es de la base; nada en otro caso. Nunca el mensaje. */
export function codigoPostgres(error: unknown): string | undefined {
  const { code } = (typeof error === "object" && error !== null ? error : {}) as { code?: unknown };
  return typeof code === "string" && CODIGO.test(code) ? code : undefined;
}

/** Lo único que el registro guarda de un error que podría llevar datos: su código de la base, si lo tiene. */
export function soloElCodigo(error: unknown): LogFields {
  const codigo = codigoPostgres(error);
  return codigo === undefined ? {} : { details: { codigo_postgres: codigo } };
}
