import { z } from "zod";

export const NIVELES_IMPACTO = ["Muy Bajo", "Bajo", "Medio", "Alto", "Muy Alto"] as const;
export type NivelImpacto = (typeof NIVELES_IMPACTO)[number];
export const nivelImpactoSchema = z.enum(NIVELES_IMPACTO);

export const ORIGENES_RIESGO = ["Oferta", "UTE", "Ejecución", "Suministrador", "Pedido"] as const;
export type OrigenRiesgo = (typeof ORIGENES_RIESGO)[number];
export const origenRiesgoSchema = z.enum(ORIGENES_RIESGO);

export const ENTIDADES_DETECTA = ["Persona", "Empresa"] as const;
export type EntidadDetecta = (typeof ENTIDADES_DETECTA)[number];
export const entidadDetectaSchema = z.enum(ENTIDADES_DETECTA);

/** Fixed list of the legacy, with its own explanations (`Entorno.cls:1889`): no table holds it. */
export const ESTRATEGIAS_MITIGACION = [
  {
    valor: "Aceptar",
    explicacion:
      "Cuando decidimos Aceptar el riesgo y no hacer nada. Requiere una autorización por parte del RAC que se lleva a cabo por medio de Calidad",
  },
  {
    valor: "Evitar",
    explicacion:
      "Cuando vamos a orientar todos nuestros planes futuros para intentar evitar el Riesgo.",
  },
  {
    valor: "Reducir",
    explicacion:
      "Cuando vamos a orientar todos nuestros planes futuros para intentar reducir las posibilidades de que el Riesgo se produzca",
  },
  {
    valor: "Transferir",
    explicacion:
      "Cuando decidimos que la gestión del trabajo con este riesgo lo va a llevar otra empresa",
  },
] as const;

export const CODIGO_BIBLIOTECA_RETIPIFICAR = "R-PR-30";

const ESCALA_A_NUM: Readonly<Record<string, number>> = {
  "muy bajo": 1,
  bajo: 2,
  medio: 3,
  alto: 4,
  "muy alto": 5,
};

const NUM_A_ESCALA: readonly NivelImpacto[] = ["Muy Bajo", "Bajo", "Medio", "Alto", "Muy Alto"];

function normalizarClave(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Computes `ImpactoGlobal` from `(plazo, calidad, coste)` using the `2026-008.2.rc1` rule (`Riesgo.cls:1607`):
 * - Scale: Muy Bajo=1, Bajo=2, Medio=3, Alto=4, Muy Alto=5.
 * - Result is `max(plazo, calidad, coste)`, EXCEPT when all three are equal and in `{2, 3, 4}`,
 *   in which case the result is bumped by +1 (Bajo->Medio, Medio->Alto, Alto->Muy Alto; 1->1, 5->5).
 */
export function calcularImpactoGlobal(
  plazo: string | null | undefined,
  calidad: string | null | undefined,
  coste: string | null | undefined,
): NivelImpacto | null {
  const p = ESCALA_A_NUM[normalizarClave(plazo)];
  const ca = ESCALA_A_NUM[normalizarClave(calidad)];
  const co = ESCALA_A_NUM[normalizarClave(coste)];
  if (!p || !ca || !co) return null;
  const maximo = Math.max(p, ca, co);
  const resultado = p === ca && ca === co && p >= 2 && p <= 4 ? maximo + 1 : maximo;
  return NUM_A_ESCALA[resultado - 1] ?? null;
}

/** Looks up `Valoracion` in the `tbriesgosvaloracion` matrix rows for `(impactoGlobal, vulnerabilidad)`. */
export function buscarValoracionEnMatriz(
  impactoGlobal: string | null | undefined,
  vulnerabilidad: string | null | undefined,
  matriz: readonly { impacto: string; vulnerabilidad: string; valoracion: string }[],
): string | null {
  const impNorm = normalizarClave(impactoGlobal);
  const vulNorm = normalizarClave(vulnerabilidad);
  if (!impNorm || !vulNorm) return null;
  const fila = matriz.find(
    (m) => normalizarClave(m.impacto) === impNorm && normalizarClave(m.vulnerabilidad) === vulNorm,
  );
  return fila?.valoracion.trim() || null;
}

/**
 * Computes `RequierePlanContingencia` (`Riesgo.cls:917`):
 * - `"No"` if state is exactly Retirado or Aceptado (approved by Calidad).
 * - `"Sí"` if state is Materializado or `valoracion` is `"Alto"` / `"Muy Alto"`.
 * - Otherwise `"No"`.
 */
export function calcularRequierePlanContingencia(entrada: {
  estado?: string | null;
  valoracion?: string | null;
}): "Sí" | "No" {
  const estadoNorm = normalizarClave(entrada.estado);
  if (estadoNorm === "retirado" || estadoNorm === "aceptado") return "No";
  if (estadoNorm === "materializado") return "Sí";
  const valNorm = normalizarClave(entrada.valoracion);
  if (valNorm === "alto" || valNorm === "muy alto") return "Sí";
  return "No";
}

export const matrizValoracionItemSchema = z.object({
  impacto: z.string(),
  vulnerabilidad: z.string(),
  valoracion: z.string(),
});
export type MatrizValoracionItem = z.infer<typeof matrizValoracionItemSchema>;

export const bibliotecaOpcionSchema = z.object({
  idRiesgoTipo: z.number().int(),
  codigo: z.string(),
  tipo: z.string().nullable(),
  familia: z.string().nullable(),
  descripcion: z.string(),
  activo: z.boolean(),
});
export type BibliotecaOpcion = z.infer<typeof bibliotecaOpcionSchema>;

export const riesgoPrincipalOpcionSchema = z.object({
  idRiesgo: z.number().int(),
  codigo: z.string(),
  codigoUnico: z.string(),
  descripcion: z.string(),
});
export type RiesgoPrincipalOpcion = z.infer<typeof riesgoPrincipalOpcionSchema>;

export const areaImpactoOpcionSchema = z.object({
  tipo: z.string(),
  indice: z.string(),
  descripcion: z.string().nullable(),
  ordinal: z.number().int().nullable(),
});
export type AreaImpactoOpcion = z.infer<typeof areaImpactoOpcionSchema>;

export const mitigacionOpcionSchema = z.object({
  valor: z.string(),
  explicacion: z.string().nullable(),
});
export type MitigacionOpcion = z.infer<typeof mitigacionOpcionSchema>;

export const opcionesRiesgoRespuestaSchema = z.object({
  idProyecto: z.number().int().positive(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  idEdicionActiva: z.number().int().positive().nullable(),
  edicionActiva: z.number().int().positive().nullable(),
  esEdicionActiva: z.boolean(),
  requiereRiesgoDeBiblioteca: z.boolean(),
  puedeEditar: z.boolean(),
  puedeCrearOferta: z.boolean(),
  responsablesAutorizados: z.array(z.string()),
  suministradoresEdicion: z.array(z.string()),
  biblioteca: z.array(bibliotecaOpcionSchema),
  riesgosMismaEdicion: z.array(riesgoPrincipalOpcionSchema),
  matrizValoracion: z.array(matrizValoracionItemSchema),
  areasImpacto: z.array(areaImpactoOpcionSchema),
  estrategiasMitigacion: z.array(mitigacionOpcionSchema),
  totalNoRetirados: z.number().int().nonnegative(),
  priorizacionesUsadas: z.array(z.number().int().positive()),
  riesgosEliminablesIds: z.array(z.number().int().positive()),
});
export type OpcionesRiesgoRespuesta = z.infer<typeof opcionesRiesgoRespuestaSchema>;

const priorizacionInputSchema = z.preprocess((val) => {
  if (val === "" || val === undefined || val === null) return null;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isNaN(n) ? val : n;
  }
  return val;
}, z
  .number()
  .int("La priorización debe ser un número entero positivo.")
  .positive("La priorización debe ser un número entero positivo.")
  .nullable());

const idRiesgoPrincipalInputSchema = z.preprocess((val) => {
  if (val === "" || val === undefined || val === null) return null;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isNaN(n) ? val : n;
  }
  return val;
}, z
  .number()
  .int("El identificador del riesgo principal no es válido.")
  .positive("El identificador del riesgo principal no es válido.")
  .nullable());

/** The legacy compares text ignoring case (`Option Compare Database`): keeps the listed form. */
const valorDeLista = <T extends z.ZodType>(valores: readonly string[], esquema: T) =>
  z.preprocess((dato) => {
    if (typeof dato !== "string") return dato;
    const texto = dato.trim().toLowerCase();
    return valores.find((v) => v.toLowerCase() === texto) ?? dato;
  }, esquema);
const nivelRecibidoSchema = valorDeLista(NIVELES_IMPACTO, nivelImpactoSchema);

export const crearRiesgoBodySchema = z.object({
  descripcion: z.string().trim().max(4000).optional().default(""),
  causaRaiz: z.string().trim().max(4000).nullable().optional(),
  fechaDetectado: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de detección debe tener formato AAAA-MM-DD."),
  entidadDetecta: valorDeLista(ENTIDADES_DETECTA, entidadDetectaSchema),
  detectadoPor: z.string().trim().min(1, "Debe indicar quién detecta el riesgo.").max(255),
  origen: valorDeLista(ORIGENES_RIESGO, origenRiesgoSchema),
  codRiesgoBiblioteca: z.string().trim().max(255).nullable().optional(),
  idRiesgoPrincipal: idRiesgoPrincipalInputSchema.optional().default(null),
  plazo: nivelRecibidoSchema,
  coste: nivelRecibidoSchema,
  calidad: nivelRecibidoSchema,
  vulnerabilidad: nivelRecibidoSchema,
  mitigacion: valorDeLista(
    ESTRATEGIAS_MITIGACION.map((e) => e.valor),
    z.string().trim().min(1, "La estrategia de mitigación es obligatoria.").max(15),
  ),
  contingencia: z.string().trim().max(15).nullable().optional(),
  priorizacion: priorizacionInputSchema.optional().default(null),
});
export type CrearRiesgoBody = z.infer<typeof crearRiesgoBodySchema>;

export const actualizarRiesgoBodySchema = crearRiesgoBodySchema;
export type ActualizarRiesgoBody = z.infer<typeof actualizarRiesgoBodySchema>;

export const riesgoMutadoResponseSchema = z.object({
  idRiesgo: z.number().int().positive(),
  idEdicion: z.number().int().positive(),
  codigoRiesgo: z.string(),
  codigoUnico: z.string(),
  impactoGlobal: z.string(),
  valoracion: z.string(),
  requierePlanContingencia: z.boolean(),
  riesgoPendienteRetipificacion: z.boolean(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type RiesgoMutadoResponse = z.infer<typeof riesgoMutadoResponseSchema>;

export const riesgoEliminadoResponseSchema = z.object({
  eliminado: z.literal(true),
  idRiesgo: z.number().int().positive(),
  idEdicion: z.number().int().positive(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type RiesgoEliminadoResponse = z.infer<typeof riesgoEliminadoResponseSchema>;
