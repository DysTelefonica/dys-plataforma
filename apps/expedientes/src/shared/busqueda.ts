import { z } from "zod";

/**
 * Búsqueda de expedientes (legacy `FormExpedientesGestion`): los 15 criterios del formulario y el
 * resultado como árbol Acuerdo marco ▸ Lote ▸ Basado sobre `idexpedientepadre`.
 */

/** AM = acuerdo marco, C = expediente individual, L = lote, B = basado (como el legacy). */
export const TIPOS_NODO = ["AM", "C", "L", "B"] as const;
export type TipoNodo = (typeof TIPOS_NODO)[number];

/** Opciones de los grupos de opciones del legacy (`MarcoPecal`, `MarcoPostAgedo`). */
export const OPCIONES_PECAL = ["con", "sin"] as const;
export const OPCIONES_POSTAGEDO = ["no", "solo"] as const;
/** «Enlazado a E2E» del legacy (combo Todos/Sí/No): ausente = «Todos». */
export const OPCIONES_E2E = ["si", "no"] as const;

/**
 * Criterios en la query string. Ausente = «Todos». Los valores por defecto del legacy
 * (Ámbito = DEFENSA, Post-AGEDO = Sólo) los pone el cliente, no el servidor.
 */
export const criteriosBusquedaSchema = z.strictObject({
  /** Palabra clave: cada palabra, en el título o el nemotécnico, o igual al Nº Exp o al ID. */
  q: z.string().trim().max(200).optional(),
  estado: z.string().min(1).max(100).optional(),
  contratista: z.string().min(1).max(255).optional(),
  pecal: z.enum(OPCIONES_PECAL).optional(),
  /** Grado de clasificación (`tbgradosclasificacion.gradoclasificacion`). */
  seguridad: z.string().min(1).max(255).optional(),
  ambito: z.string().min(1).max(50).optional(),
  /** Nº Exp: `CodExp` igual (sin distinguir mayúsculas ni tildes). */
  codigo: z.string().min(1).max(255).optional(),
  idexp: z.coerce.number().int().positive().optional(),
  tecnico: z.string().min(1).max(255).optional(),
  calidad: z.string().min(1).max(255).optional(),
  comercial: z.string().min(1).max(255).optional(),
  jp: z.string().min(1).max(255).optional(),
  rac: z.string().min(1).max(255).optional(),
  postagedo: z.enum(OPCIONES_POSTAGEDO).optional(),
  /** Enlace vivo en `tbe2eenlaces` (`fechabaja` nula): `si` lo exige, `no` lo excluye. */
  e2e: z.enum(OPCIONES_E2E).optional(),
});
export type CriteriosBusqueda = z.infer<typeof criteriosBusquedaSchema>;

/**
 * «Post AGEDO» solo lo elige la persona administradora (decisión del propietario; en el Access lo elige
 * cualquiera): las demás buscan siempre entre los posteriores a AGEDO, pidan lo que pidan.
 */
export const criteriosPermitidos = (c: CriteriosBusqueda, esAdmin: boolean): CriteriosBusqueda =>
  esAdmin ? c : { ...c, postagedo: "solo" };

/** Tope de `ids` al exportar una lista: el de coincidencias de una búsqueda. */
export const MAX_IDS_EXPORTACION = 2000;

/**
 * Las dos consultas de `FormEleccionTipoConsulta`: «Consulta Completa» (todas las columnas del informe)
 * y «Consulta Simple» (las 13 de `Entorno.ColCamposInformeSimple`). Sin indicarla, la completa.
 */
export const OPCIONES_CONSULTA = ["completa", "simple"] as const;
export type Consulta = (typeof OPCIONES_CONSULTA)[number];

/** Ids separados por comas, en el orden en que se piden. */
const listaIds = z
  .string()
  .regex(/^[1-9]\d{0,8}(,[1-9]\d{0,8})*$/, "Lista de ids no válida.")
  .transform((v) => v.split(",").map(Number))
  .refine((v) => v.length <= MAX_IDS_EXPORTACION, `Como máximo ${MAX_IDS_EXPORTACION} ids.`);

/**
 * La exportación acepta los criterios y, además, `ids` (lista separada por comas) para quedarse con
 * esos expedientes, en ese orden; el cliente lo usa para exportar exactamente las filas que muestra una lista.
 */
export const exportarBusquedaSchema = criteriosBusquedaSchema.extend({
  ids: listaIds.optional(),
  consulta: z.enum(OPCIONES_CONSULTA).optional(),
});

/**
 * Informe Unificado (`ComandoInformeUnificado`): el contenido de las tres listas, en su orden, más los
 * criterios con que se hizo la búsqueda (los derivados solo entran si los cumplen).
 */
export const informeUnificadoSchema = criteriosBusquedaSchema
  .extend({
    am: listaIds.optional(),
    lo: listaIds.optional(),
    ba: listaIds.optional(),
    consulta: z.enum(OPCIONES_CONSULTA).optional(),
  })
  .refine(
    (v) => (v.am?.length ?? 0) + (v.lo?.length ?? 0) + (v.ba?.length ?? 0) <= MAX_IDS_EXPORTACION,
    { message: `Como máximo ${MAX_IDS_EXPORTACION} ids.`, path: ["ids"] },
  );

/** Hijos directos de un AM (lotes y basados) o de un lote (basados): `GET /api/busqueda/hijos?id=`. */
export const hijosBusquedaQuerySchema = z.strictObject({ id: z.coerce.number().int().positive() });

export const nodoBusquedaSchema = z.object({
  id: z.number().int(),
  /** Id del nodo padre si también viene en `nodos`; null en las raíces (AM o C). */
  padre: z.number().int().nullable(),
  tipo: z.enum(TIPOS_NODO),
  /** Nº Exp (`CodExp`); `null` si no tiene. */
  codigo: z.string().nullable(),
  titulo: z.string(),
  nemotecnico: z.string().nullable(),
  /** Nº del lote o del basado dentro de su padre (`ordinal`). */
  ordinal: z.string().nullable(),
  estado: z.string().nullable(),
  organo: z.string().nullable(),
  ejercito: z.string().nullable(),
  inicio: z.string().nullable(),
  fin: z.string().nullable(),
  contratista: z.string().nullable(),
  /** false = no cumple los criterios; viene como «contexto» porque contiene resultados. */
  coincide: z.boolean(),
});
export type NodoBusqueda = z.infer<typeof nodoBusquedaSchema>;

export const hijosBusquedaSchema = z.object({ nodos: z.array(nodoBusquedaSchema) });
export type HijosBusqueda = z.infer<typeof hijosBusquedaSchema>;

export const resultadoBusquedaSchema = z.object({
  /** Coincidencias más sus ancestros de contexto, ordenados por código. */
  nodos: z.array(nodoBusquedaSchema),
  /** Solo coincidencias, por tipo. */
  recuentos: z.object({
    am: z.number().int(),
    individuales: z.number().int(),
    lotes: z.number().int(),
    basados: z.number().int(),
  }),
});
export type ResultadoBusqueda = z.infer<typeof resultadoBusquedaSchema>;

/**
 * Pie de la búsqueda (`lblUltimaModificacion`, `Form_FormExpedientesGestion.cls:52-66`): el texto
 * «Última modificación por … para el Exp … el …» o «Aún sin registrar»; `null` si el legacy no lo muestra
 * (quien no es administrador con el formulario abierto para editar).
 */
export const ultimoCambioSchema = z.object({ texto: z.string().nullable() });
export type UltimoCambioPie = z.infer<typeof ultimoCambioSchema>;

/** Valores para los desplegables y grupos de opciones, sacados de los datos. */
export const opcionesBusquedaSchema = z.object({
  estados: z.array(z.string()),
  contratistas: z.array(z.string()),
  seguridad: z.array(z.string()),
  ambitos: z.array(z.string()),
  codigos: z.array(z.string()),
  ids: z.array(z.number().int()),
  tecnicos: z.array(z.string()),
  calidad: z.array(z.string()),
  comerciales: z.array(z.string()),
  jps: z.array(z.string()),
  racs: z.array(z.string()),
});
export type OpcionesBusqueda = z.infer<typeof opcionesBusquedaSchema>;
