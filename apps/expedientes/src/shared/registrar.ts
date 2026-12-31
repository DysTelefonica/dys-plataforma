import { z } from "zod";
import { esFecha } from "./expediente-dominio.js";

/*
 * Registrar la cabecera de un expediente existente (General y Fechas): el cuerpo del `PUT` y lo que
 * el modo de edición necesita. Calca `Form_FormExpediente.RellenarDTO`
 * (`forms/Form_FormExpediente.cls:495-575`), que es lo que `ExpedienteOperaciones.Registrar`
 * (`classes/ExpedienteOperaciones.cls:28-625`) recibe de los dos subformularios.
 */

const texto = (max: number) => z.string().max(max);
/** Las columnas `text` de PostgreSQL no tienen tope propio: este es de sensatez, no una regla del legacy. */
const LARGO = 100_000;
/** Una fecha `YYYY-MM-DD` que existe en el calendario, o vacía. */
const fecha = z.string().refine((v) => v === "" || esFecha(v));
/** `Sí`, `No` o vacío (los combos del legacy). */
const siNo = z.enum(["", "Sí", "No"]);
const idCatalogo = z.number().int().min(1).max(2_147_483_647).nullable();
const importe = z.number().finite().min(-1e15).max(1e15).nullable();

/**
 * Las tres opciones del combo AGEDYS (`Entorno.ColTiposAplicaAgedys`, `classes/Entorno.cls:427-434`):
 * «No», «Sí Exp Normal» y «Sí Exp Genérico (OTROS_COMERCIALES)»; `null` es el combo sin elegir.
 */
export const AGEDYS = ["no", "normal", "generico"] as const;
export type OpcionAgedys = (typeof AGEDYS)[number];
export const AGEDYS_TEXTO: Record<OpcionAgedys, string> = {
  no: "No",
  normal: "Sí Exp Normal",
  generico: "Sí Exp Genérico (OTROS_COMERCIALES)",
};

/** `AGEDYSAplica` y `AGEDYSGenerico` de cada opción (`Form_FormExpediente.RellenarDTO`, `:508-523`). */
export function agedysDe(opcion: OpcionAgedys | null): { aplica: string; generico: string } {
  if (opcion === "no") return { aplica: "No", generico: "" };
  if (opcion === "generico") return { aplica: "Sí", generico: "Sí" };
  if (opcion === "normal") return { aplica: "Sí", generico: "No" };
  return { aplica: "", generico: "" };
}

/** La opción del combo para lo guardado (`Form_FormExpedienteGeneral.EstablecerDatos`, `:283-297`). */
export function opcionAgedys(aplica: string | null, generico: string | null): OpcionAgedys | null {
  const a = aplica?.toLowerCase();
  const g = generico?.toLowerCase();
  if (a === "no") return "no";
  if (a !== "sí") return null;
  if (g === "no") return "normal";
  return g === "sí" ? "generico" : null;
}

/**
 * Todos los campos de las pestañas General y Fechas; lo que el legacy llama «vacío» llega como `""` o `null`.
 * Los responsables de calidad y de seguridad no están: solo se gestionan en Entidades. El esquema es
 * estricto, así que un cuerpo que los lleve se rechaza (400) sin escribir nada.
 */
export const registrarSchema = z.strictObject({
  // General
  ambito: texto(10),
  aplicaestado: siNo,
  agedys: z.enum(AGEDYS).nullable(),
  /** Solo informa: el servidor no lo lee, como `RellenarDTO`. */
  hpsaplica: siNo,
  codexp: texto(255),
  codexplargo: texto(255),
  importelicitacion: importe,
  importecontratacion: importe,
  titulo: texto(LARGO),
  objetocontrato: texto(LARGO),
  idgradoclasificacion: idCatalogo,
  nemotecnico: texto(255),
  ordinal: texto(255),
  idorganocontratacion: idCatalogo,
  idejercito: idCatalogo,
  idoficinaprograma: idCatalogo,
  cods4h: texto(255),
  npedido: texto(255),
  codproyecto: texto(255),
  codigoactividad: texto(255),
  accesosharepoint: texto(LARGO),
  observaciones: texto(LARGO),
  postagedo: siNo,
  aplicatareas4h: siNo,
  // Fechas
  fechainiciolicitacion: fecha,
  fechapreoferta: fecha,
  fechaoferta: fecha,
  fechadesestimada: fecha,
  fechaperdida: fecha,
  fechainiciocontrato: fecha,
  fechafincontrato: fecha,
  garantiameses: texto(255),
  fechaadjudicacion: fecha,
  fechafirmacontrato: fecha,
  fechacertificacion: fecha,
});
export type CuerpoRegistrar = z.infer<typeof registrarSchema>;

/** Lo que responde el `PUT`: el estado que ha quedado guardado y los avisos que no impiden guardar. */
export const respuestaRegistrarSchema = z.object({
  estado: z.string().nullable(),
  avisos: z.array(z.string()),
});
export type RespuestaRegistrar = z.infer<typeof respuestaRegistrarSchema>;

const opcion = z.object({ id: z.number().int(), nombre: z.string() });
export type OpcionCombo = z.infer<typeof opcion>;

/**
 * Lo que el modo de edición pide al abrirse: las listas de los combos
 * (`Form_FormExpedienteGeneral.EstablecerCombos`, `:435-575`), las banderas y el padre con los que se
 * calculan el tipo y el nemotécnico, y el enlace con E2E (`OrdinalE2E` solo se ve enlazado, `:250-274`).
 */
export const datosEdicionSchema = z.object({
  grados: z.array(opcion),
  organos: z.array(opcion),
  ejercitos: z.array(opcion),
  oficinas: z.array(opcion),
  calidad: z.array(opcion),
  seguridad: z.array(opcion),
  banderas: z.object({
    esam: z.string().nullable(),
    eslote: z.string().nullable(),
    esbasado: z.string().nullable(),
    esexpediente: z.string().nullable(),
  }),
  padre: z
    .object({
      esam: z.string().nullable(),
      eslote: z.string().nullable(),
      nemotecnico: z.string().nullable(),
    })
    .nullable(),
  enlazadoE2E: z.boolean(),
  ordinalE2E: z.number().int().nullable(),
});
export type DatosEdicion = z.infer<typeof datosEdicionSchema>;

export const MENSAJES_REGISTRAR = {
  soloPerfil: "Solo las personas tramitadoras pueden modificar la cabecera del expediente.",
  idNoValido: "El identificador del expediente no es válido.",
  noEncontrado: "Expediente no encontrado.",
  /** `Form_FormExpediente.cls:73`. */
  sinCambios: "Ningún cambio que guardar",
  /** `Form_FormExpedienteGeneral.cls:829`: el aviso que no impide guardar. */
  ordinalRepetido: (otro: string) => `El número ya ha sido usado para el Expediente : ${otro}`,
} as const;
