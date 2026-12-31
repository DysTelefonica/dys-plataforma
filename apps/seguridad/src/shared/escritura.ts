import { z } from "zod";
import { juridicasSchema } from "./buscador.js";
import type { FichaRegistro } from "./ficha.js";
import {
  type DefinicionTipo,
  MAX_LONGITUD_TEXTO_DEFECTO,
  maxLongitudCampo,
  maxLongitudNotas,
} from "./tipos.js";

/** Header required by `@dys/identidad` to confirm write operations while acting as another user. */
export const CABECERA_CONFIRMAR_ACTUAR = "X-Confirmar-Actuar";

/** Code of the `409 Conflict` when the record to delete does not have the confirmed attachments and relations. */
export const CODIGO_CONFLICTO_DEPENDENCIAS = "registro_con_dependencias";

/** What the edit answers when nothing changes: nothing is written, as in the legacy application. */
export const SIN_CAMBIOS = "Ningún cambio que registrar.";

/** Who writes is stored with each record, always by the network user. */
export const SIN_USUARIO_DE_RED =
  "No se puede guardar: su cuenta no tiene usuario de red. Pida a la administración de la Lanzadera que lo complete.";

const PATRON_FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validates that a string is a real calendar date in `YYYY-MM-DD` format. */
export function esFechaCalendarioValida(valor: string): boolean {
  const m = PATRON_FECHA_ISO.exec(valor);
  if (!m) return false;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (anio < 1900 || anio > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
  );
}

const conSaltosSimples = (texto: string) => texto.replace(/\r\n/g, "\n");
/** Texts are stored as typed, with the line breaks the legacy application needs; blank ones, as NULL. */
const aGuardar = (texto: string): string | null =>
  texto.trim() === "" ? null : conSaltosSimples(texto).replace(/\n/g, "\r\n");

/** The length that counts against the limit of the column. */
export const longitudAlGuardar = (texto: string) => (aGuardar(texto) ?? "").length;

/** Shared payload schema for `POST /api/registros/:idTipo`, also the shape of the edit form. */
export const cuerpoEscrituraRegistroSchema = z.object({
  asunto: z
    .string({ error: "El asunto es obligatorio." })
    .refine((v) => v.trim() !== "", "El asunto es obligatorio.")
    .max(
      MAX_LONGITUD_TEXTO_DEFECTO,
      `El asunto no puede superar los ${MAX_LONGITUD_TEXTO_DEFECTO} caracteres.`,
    ),
  fecha: z
    .string({ error: "La fecha principal es obligatoria." })
    .trim()
    .min(1, "La fecha principal es obligatoria.")
    .refine(esFechaCalendarioValida, {
      message: "La fecha principal debe tener un formato válido (AAAA-MM-DD).",
    }),
  juridicas: juridicasSchema.refine((j) => j.tde || j.tme || j.tsol || j.tis, {
    message: "Debe seleccionar al menos una entidad jurídica.",
  }),
  notas: z
    .string()
    .nullable()
    .optional()
    .transform((v) => aGuardar(v ?? "")),
  camposEspecificos: z.record(z.string(), z.string().nullable().optional()).optional().default({}),
});

export type CuerpoEscrituraRegistro = z.input<typeof cuerpoEscrituraRegistroSchema>;

export type DatosEscrituraNormalizados = {
  asunto: string;
  fecha: string;
  juridicas: {
    tde: boolean;
    tme: boolean;
    tsol: boolean;
    tis: boolean;
  };
  notas: string | null;
  camposEspecificos: Record<string, string | null>;
};

export type ResultadoValidacionEscritura =
  | { ok: true; datos: DatosEscrituraNormalizados }
  | { ok: false; error: string; erroresCampo: Record<string, string> };

/**
 * Validates and normalizes a create/update record payload strictly against the frozen allowlist
 * definition of `tipo` (mandatory fields, exact per-column lengths, calendar dates, and zero
 * unknown column keys).
 */
export function validarCuerpoParaTipo(
  tipo: DefinicionTipo,
  entrada: unknown,
): ResultadoValidacionEscritura {
  const erroresCampo: Record<string, string> = {};
  const parsed = cuerpoEscrituraRegistroSchema.safeParse(entrada);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const clave = issue.path.join(".") || "general";
      if (!erroresCampo[clave]) erroresCampo[clave] = issue.message;
    }
    const primero = parsed.error.issues[0]?.message ?? "Los datos del registro no son válidos.";
    return { ok: false, error: primero, erroresCampo };
  }

  const base = parsed.data;
  const limiteNotas = maxLongitudNotas(tipo);
  if (base.notas !== null && base.notas.length > limiteNotas) {
    erroresCampo.notas = `Las notas no pueden superar los ${limiteNotas} caracteres en este tipo de registro.`;
  }

  const columnasPermitidas = new Map(tipo.campos.map((c) => [c.columna, c]));
  for (const columna of Object.keys(base.camposEspecificos)) {
    if (!columnasPermitidas.has(columna)) {
      erroresCampo[`camposEspecificos.${columna}`] =
        "El campo indicado no pertenece a este tipo de registro.";
    }
  }

  const camposNormalizados: Record<string, string | null> = {};
  for (const campo of tipo.campos) {
    const crudo = base.camposEspecificos[campo.columna];
    const escrito = typeof crudo === "string" ? crudo : "";
    // The filters look for the values of a list without outer blanks.
    const texto = aGuardar(campo.tipo === "lista" ? escrito.trim() : escrito);
    if (texto === null) {
      camposNormalizados[campo.columna] = null;
      continue;
    }
    if (campo.tipo === "fecha") {
      if (!esFechaCalendarioValida(texto.trim())) {
        erroresCampo[`camposEspecificos.${campo.columna}`] =
          `${campo.etiqueta} debe tener un formato de fecha válido (AAAA-MM-DD).`;
      } else {
        camposNormalizados[campo.columna] = texto.trim();
      }
      continue;
    }
    const limite = maxLongitudCampo(campo);
    if (texto.length > limite) {
      erroresCampo[`camposEspecificos.${campo.columna}`] =
        `${campo.etiqueta} no puede superar los ${limite} caracteres.`;
    } else {
      camposNormalizados[campo.columna] = texto;
    }
  }

  const primerError = Object.values(erroresCampo)[0];
  if (primerError) {
    return { ok: false, error: primerError, erroresCampo };
  }

  return {
    ok: true,
    datos: {
      asunto: base.asunto,
      fecha: base.fecha,
      juridicas: base.juridicas,
      notas: base.notas,
      camposEspecificos: camposNormalizados,
    },
  };
}

/** Payload of `PUT /api/registros/:idTipo/:id`: only what changes; a missing field stays as it is. */
export const cuerpoEdicionRegistroSchema = z
  .strictObject({
    asunto: z.string(),
    fecha: z.string().nullable(),
    juridicas: juridicasSchema.partial(),
    notas: z.string().nullable(),
    camposEspecificos: z.record(z.string(), z.string().nullable()),
  })
  .partial();
export type CuerpoEdicionRegistro = z.infer<typeof cuerpoEdicionRegistroSchema>;

/** What the edit form shows of a record. */
export type RegistroEditable = Pick<FichaRegistro, "asunto" | "fecha" | "juridicas" | "notas"> & {
  camposEspecificos: Pick<FichaRegistro["camposEspecificos"][number], "columna" | "valor">[];
};

/** Also blanks where there is nothing. */
const igual = (nuevo: string | null | undefined, actual: string | null | undefined) =>
  conSaltosSimples(nuevo ?? "") === conSaltosSimples(actual ?? "") ||
  (!actual && aGuardar(nuevo ?? "") === null);

/** The fields of `edicion` that differ from `actual`. */
function cambiosRespectoA(
  actual: RegistroEditable,
  edicion: CuerpoEdicionRegistro,
): CuerpoEdicionRegistro {
  const cambios: CuerpoEdicionRegistro = {};
  if (edicion.asunto !== undefined && !igual(edicion.asunto, actual.asunto)) {
    cambios.asunto = edicion.asunto;
  }
  if (edicion.fecha !== undefined && !igual(edicion.fecha?.trim(), actual.fecha)) {
    cambios.fecha = edicion.fecha;
  }
  if (edicion.notas !== undefined && !igual(edicion.notas, actual.notas)) {
    cambios.notas = edicion.notas;
  }
  const juridicas = Object.entries(edicion.juridicas ?? {}).filter(
    ([clave, valor]) => valor !== actual.juridicas[clave as keyof typeof actual.juridicas],
  );
  if (juridicas.length > 0) cambios.juridicas = Object.fromEntries(juridicas);
  const valores = new Map(actual.camposEspecificos.map((c) => [c.columna, c.valor]));
  const campos = Object.entries(edicion.camposEspecificos ?? {}).filter(
    ([columna, valor]) => !valores.has(columna) || !igual(valor, valores.get(columna)),
  );
  if (campos.length > 0) cambios.camposEspecificos = Object.fromEntries(campos);
  return cambios;
}

export type ResultadoEdicion =
  | { ok: true; cambios: CuerpoEdicionRegistro }
  | { ok: false; error: string; erroresCampo: Record<string, string> };

/**
 * Validates an edit against the record it changes and returns only what changes, ready to be stored. The mandatory
 * fields are checked on the whole record; the rest, only where the person has changed it.
 */
export function validarEdicion(
  tipo: DefinicionTipo,
  actual: RegistroEditable,
  edicion: CuerpoEdicionRegistro,
): ResultadoEdicion {
  const cambios = cambiosRespectoA(actual, edicion);
  if (Object.keys(cambios).length === 0) {
    return { ok: false, error: SIN_CAMBIOS, erroresCampo: {} };
  }
  const sinTocar = (valor: string | null, valido: string) => (valor?.trim() ? valido : "");
  const validacion = validarCuerpoParaTipo(tipo, {
    asunto: cambios.asunto ?? sinTocar(actual.asunto, "sin cambios"),
    fecha: cambios.fecha === undefined ? sinTocar(actual.fecha, "2000-01-01") : cambios.fecha,
    juridicas: { ...actual.juridicas, ...cambios.juridicas },
    notas: cambios.notas,
    camposEspecificos: cambios.camposEspecificos,
  });
  if (!validacion.ok) return validacion;
  const { datos } = validacion;
  return {
    ok: true,
    cambios: {
      ...cambios,
      ...(cambios.asunto !== undefined && { asunto: datos.asunto }),
      ...(cambios.fecha !== undefined && { fecha: datos.fecha }),
      ...(cambios.notas !== undefined && { notas: datos.notas }),
      ...(cambios.camposEspecificos && {
        camposEspecificos: Object.fromEntries(
          Object.keys(cambios.camposEspecificos).map((c) => [
            c,
            datos.camposEspecificos[c] ?? null,
          ]),
        ),
      }),
    },
  };
}

const recuentoConfirmado = z.string().regex(/^\d+$/).transform(Number).default(0);

/** Query of `DELETE /api/registros/:idTipo/:id`: the counts the person has seen and confirmed. */
export const consultaBajaRegistroSchema = z.object({
  adjuntos: recuentoConfirmado,
  relaciones: recuentoConfirmado,
});
export type RecuentosBaja = z.infer<typeof consultaBajaRegistroSchema>;

export const conflictoBajaSchema = z.object({
  error: z.string(),
  codigo: z.literal(CODIGO_CONFLICTO_DEPENDENCIAS),
  adjuntos: z.number().int().nonnegative(),
  relaciones: z.number().int().nonnegative(),
});
export type ConflictoBaja = z.infer<typeof conflictoBajaSchema>;
