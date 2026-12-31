import { z } from "zod";
import type { TipoNodo } from "./busqueda.js";

/*
 * Cambiar Tipo (legacy `FormExpedienteCambioTipo` y `FormExpedientesGestion.CambiarTipo`): a qué tipos
 * puede convertirse cada tipo de expediente, qué padre exige cada conversión y los mensajes del legacy.
 */

/** Las conversiones del combo del legacy («Convertir a …»). */
export const TIPOS_CAMBIO = [
  "acuerdo-marco",
  "lote",
  "lote-de-acuerdo-marco",
  "basado",
  "independiente",
] as const;
export type TipoCambio = (typeof TIPOS_CAMBIO)[number];

/** El texto del combo del legacy (`EstablecerDatos`, `.cls:233-253`). */
export const ETIQUETA_CAMBIO: Record<TipoCambio, string> = {
  "acuerdo-marco": "Convertir a Acuerdo Marco",
  lote: "Convertir a Lote",
  "lote-de-acuerdo-marco": "Convertir a Lote de Acuerdo Marco",
  basado: "Convertir a Basado",
  independiente: "Convertir a Expediente Independiente",
};

/** `EnumTipoExpediente` del legacy sin el HPS, que `getTipoCalculado` nunca devuelve. */
export type TipoOrigen = "AM" | "Lote" | "BasadoDeAM" | "BasadoDeLote" | "Individual";

const BASADO: TipoCambio[] = ["acuerdo-marco", "lote", "independiente", "basado"];

/** Opciones del combo por tipo actual, en el orden del legacy (`EstablecerDatos`). */
export const CAMBIOS_POR_ORIGEN: Record<TipoOrigen, readonly TipoCambio[]> = {
  AM: ["lote", "basado", "independiente"],
  Lote: ["lote-de-acuerdo-marco", "acuerdo-marco", "basado", "independiente"],
  BasadoDeAM: BASADO,
  BasadoDeLote: BASADO,
  Individual: ["acuerdo-marco", "lote", "basado"],
};

/** Los tipos del legacy de las listas (AM, C, LOTE, BASADO) a su tipo calculado; el basado no distingue su padre. */
export const ORIGEN_DE_NODO: Record<TipoNodo, readonly TipoOrigen[]> = {
  AM: ["AM"],
  C: ["Individual"],
  L: ["Lote"],
  B: ["BasadoDeAM", "BasadoDeLote"],
};

/** `Tipo_AfterUpdate` (`.cls:286-330`): solo estas conversiones habilitan el campo «ID padre». */
export const ADMITE_PADRE: Record<TipoCambio, boolean> = {
  "acuerdo-marco": false,
  lote: true,
  "lote-de-acuerdo-marco": true,
  basado: true,
  independiente: false,
};

export const MENSAJES = {
  sinTipo: "Seleccione el cambio de tipo",
  padreNoRegistrado: "El IDExpediente indicado no se encuentra registrado",
  loteSoloDeAM: "Un Lote puede tener un padre sólo de tipo Acuerdo Marco",
  basadoSinPadre:
    "Para Convertir en Basado, hemos de indicar un IDExpediente padre de tipo Acuerdo Marco o Lote",
  independienteConPadre:
    "Para Convertir en Expediente Independiente,no hemos de indicar un IDExpediente padre",
  loteDeAMSinPadre:
    "Para Convertir a Lote de Acuerdo Marco. Hemos de rellenar el ID del Acuerdo Marco",
  seleccion: "Ha de seleccionar un expediente del tipo adecuado de la lista",
  derivadosAM:
    "El AM tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
  derivadosLote:
    "El Lote tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
  padreAMoLote: "Se ha de seleccionar un AM o un Lote",
  // Defectos del legacy corregidos en la web (docs/defectos-legacy.md).
  propioPadre: "Un expediente no puede ser su propio padre",
  noDisponible: "El cambio de tipo elegido no está disponible para este tipo de expediente",
  derivadosBasado:
    "Este basado tiene derivados y su padre no es un Acuerdo Marco ni un Lote. Antes de cambiarlo, cambie de padre o elimine los expedientes que derivan de él",
  sinTipoActual: "El expediente no tiene un tipo que se pueda cambiar",
} as const;

/**
 * `tipo` vacío o ausente = «Seleccione el cambio de tipo»; `idpadre` ausente o nulo = campo vacío.
 * El tipo se valida contra `TIPOS_CAMBIO` en el servidor, para dar el mensaje del legacy.
 */
export const cambiarTipoSchema = z.strictObject({
  tipo: z.string().max(100).optional(),
  idpadre: z.number().int().positive().nullable().optional(),
});
export type CambiarTipo = z.infer<typeof cambiarTipoSchema>;

/** Lo que necesita la lista para refrescarse: el expediente y cómo ha quedado. */
export const resultadoCambioTipoSchema = z.object({
  id: z.number().int(),
  tipo: z.enum(["AM", "C", "L", "B"]),
  idpadre: z.number().int().nullable(),
});
export type ResultadoCambioTipo = z.infer<typeof resultadoCambioTipoSchema>;

/** Candidatos a padre (`getColBusquedaParaCambio`): por palabra clave en Nº Exp., título o nemotécnico. */
export const consultaPadresSchema = z.strictObject({ q: z.string().trim().min(1).max(100) });

export const padreCandidatoSchema = z.object({
  id: z.number().int(),
  tipo: z.enum(["AM", "C", "L", "B"]),
  /** El código largo o, si no tiene, el Nº Exp. */
  codigo: z.string(),
  /** El Nº Exp. (`CodExp`), que es el que enseña el Access. */
  codexp: z.string(),
  titulo: z.string(),
  nemotecnico: z.string().nullable(),
  /** Fechas de inicio y fin de contrato y de fin de garantía (AAAA-MM-DD). */
  inicio: z.string().nullable(),
  fin: z.string().nullable(),
  finGarantia: z.string().nullable(),
});
export type PadreCandidato = z.infer<typeof padreCandidatoSchema>;

/** Todas las coincidencias, sin tope, como el Access. */
export const padresSchema = z.object({ padres: z.array(padreCandidatoSchema) });
export type Padres = z.infer<typeof padresSchema>;
