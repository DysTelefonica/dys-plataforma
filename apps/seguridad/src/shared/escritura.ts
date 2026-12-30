import { z } from "zod";
import { juridicasSchema } from "./buscador.js";
import {
  type DefinicionTipo,
  MAX_LONGITUD_TEXTO_DEFECTO,
  maxLongitudCampo,
  maxLongitudNotas,
} from "./tipos.js";

/** Header required by `@dys/identidad` to confirm write operations while acting as another user. */
export const CABECERA_CONFIRMAR_ACTUAR = "X-Confirmar-Actuar";

/** Machine-readable code returned with `409 Conflict` when deleting a record with dependencies. */
export const CODIGO_CONFLICTO_DEPENDENCIAS = "registro_con_dependencias";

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

/** Shared payload schema for `POST /api/registros/:idTipo` and `PUT /api/registros/:idTipo/:id`. */
export const cuerpoEscrituraRegistroSchema = z.object({
  asunto: z
    .string({ error: "El asunto es obligatorio." })
    .trim()
    .min(1, "El asunto es obligatorio.")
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
    .transform((v) => {
      if (v === undefined || v === null) return null;
      const limpia = v.trim();
      return limpia === "" ? null : limpia;
    }),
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
    const texto = typeof crudo === "string" ? crudo.trim() : "";
    if (texto === "") {
      camposNormalizados[campo.columna] = null;
      continue;
    }
    if (campo.tipo === "fecha") {
      if (!esFechaCalendarioValida(texto)) {
        erroresCampo[`camposEspecificos.${campo.columna}`] =
          `${campo.etiqueta} debe tener un formato de fecha válido (AAAA-MM-DD).`;
      } else {
        camposNormalizados[campo.columna] = texto;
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

export const conflictoBajaSchema = z.object({
  error: z.string(),
  codigo: z.literal(CODIGO_CONFLICTO_DEPENDENCIAS),
  adjuntos: z.number().int().nonnegative(),
  relaciones: z.number().int().nonnegative(),
});
export type ConflictoBaja = z.infer<typeof conflictoBajaSchema>;
