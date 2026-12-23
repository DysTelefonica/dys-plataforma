import { z } from "zod";
import { type CuerpoRegistrar, datosEdicionSchema, registrarSchema } from "./registrar.js";

/*
 * Alta de un expediente (EXP-CAP-001, EXP-065 a 068). El resultado en la base es el del legacy
 * (`FormExpedienteAltaTipo` + `ExpedienteOperaciones.Registrar` con `p_ExpedienteAlInicio Is Nothing`);
 * la web solo cambia cómo se llega a él:
 *  - Sin padre: Acuerdo Marco, Lote sin AM o Expediente individual (`ColTiposExpedientesNoDerivados`,
 *    `Entorno.cls:505-524`; el de «Sólo para HPS» es otra pantalla, Fase 2 paso 6).
 *  - Derivado («Alta Deriv.»): Lote de un AM, o Contrato basado de un AM o de un Lote
 *    (`Form_FormExpedientesGestion.cls:2485-2547`).
 */

/** Los tipos que se pueden dar de alta: `lote` sin padre es un lote sin AM; con padre, derivado. */
export const TIPOS_ALTA = ["am", "lote", "individual", "basado"] as const;
export type TipoAlta = (typeof TIPOS_ALTA)[number];

/** `SetDatosDeExpedienteTipo` (`modules/FUNCIONES UTILES.bas:2068-2114`): las banderas de cada tipo. */
export const BANDERAS_ALTA: Record<
  TipoAlta,
  { esam: "Sí" | "No"; eslote: "Sí" | "No"; esbasado: "Sí" | "No"; esexpediente: "Sí" | "No" }
> = {
  am: { esam: "Sí", eslote: "No", esbasado: "No", esexpediente: "No" },
  lote: { esam: "No", eslote: "Sí", esbasado: "No", esexpediente: "No" },
  individual: { esam: "No", eslote: "No", esbasado: "No", esexpediente: "Sí" },
  basado: { esam: "No", eslote: "No", esbasado: "Sí", esexpediente: "No" },
};

/** El cuerpo del `POST /api/expedientes`: el tipo, el padre (solo en derivados) y la cabecera. */
export const altaSchema = registrarSchema.extend({
  tipoAlta: z.enum(TIPOS_ALTA),
  idexpedientepadre: z.number().int().min(1).max(2_147_483_647).nullable(),
});
export type CuerpoAlta = z.infer<typeof altaSchema>;

/** Lo que pide la pantalla de alta: `tipo` y, en un derivado, `padre`. */
export const consultaPropuestaSchema = z.strictObject({
  tipo: z.enum(TIPOS_ALTA),
  padre: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
});

/** La cabecera propuesta (vacía o heredada del padre) y los datos del modo de edición. */
export const propuestaAltaSchema = z.object({
  cuerpo: registrarSchema,
  edicion: datosEdicionSchema,
  /** El título del padre, para que la pantalla lo muestre; `null` sin padre. */
  tituloPadre: z.string().nullable(),
});
export type PropuestaAlta = z.infer<typeof propuestaAltaSchema>;

export const respuestaAltaSchema = z.object({
  id: z.number().int(),
  estado: z.string().nullable(),
  avisos: z.array(z.string()),
});
export type RespuestaAlta = z.infer<typeof respuestaAltaSchema>;

/** La cabecera de un alta sin padre: todo vacío; POSTAGEDO «Sí» (`Form_FormExpedienteGeneral.cls:392-396`). */
export const CUERPO_VACIO: CuerpoRegistrar = {
  ambito: "",
  aplicaestado: "",
  agedys: null,
  hpsaplica: "",
  codexp: "",
  codexplargo: "",
  importelicitacion: null,
  importecontratacion: null,
  titulo: "",
  objetocontrato: "",
  idgradoclasificacion: null,
  nemotecnico: "",
  ordinal: "",
  idorganocontratacion: null,
  idejercito: null,
  idoficinaprograma: null,
  idresponsablecalidad: null,
  idresponsableseguridad: null,
  cods4h: "",
  npedido: "",
  codproyecto: "",
  codigoactividad: "",
  accesosharepoint: "",
  observaciones: "",
  postagedo: "Sí",
  aplicatareas4h: "",
  fechainiciolicitacion: "",
  fechapreoferta: "",
  fechaoferta: "",
  fechadesestimada: "",
  fechaperdida: "",
  fechainiciocontrato: "",
  fechafincontrato: "",
  garantiameses: "",
  fechaadjudicacion: "",
  fechafirmacontrato: "",
  fechacertificacion: "",
};

export const MENSAJES_ALTA = {
  soloPerfil: "Solo las personas tramitadoras pueden dar de alta expedientes.",
  padreNoEncontrado: "El expediente padre no existe.",
  /** El legacy no ofrece estas combinaciones: sus botones están deshabilitados (`Form_FormExpedientesGestion.cls:1990-1998, 3004-3018`). */
  padreNoValido: "Ese tipo de expediente no puede derivarse de ese padre.",
  sinPadre: "Ese tipo de expediente no tiene padre.",
  basadoSinPadre: "Un contrato basado necesita un Acuerdo Marco o un Lote como padre.",
} as const;
