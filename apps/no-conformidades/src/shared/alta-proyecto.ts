import { z } from "zod";
import { idSchema, texto } from "./nc-proyecto.js";
import { textoEscrito } from "./texto.js";

/** Las dos listas fijas de la ficha del Access, con su errata: «Provedor» es lo que se guarda. */
export const DETECTADO_POR = ["Cliente", "RAC", "Provedor", "Telefónica"] as const;
/** Como se enseña: sin la errata con la que se guarda. */
export const textoDetectadoPor = (valor: string) => (valor === "Provedor" ? "Proveedor" : valor);
export const ENTIDADES_RESPONSABLES = ["Subcontratista", "Cliente", "Telefónica"] as const;

const obligatorio = textoEscrito.min(1);
/** Lo opcional puede faltar o ir vacío. */
const opcional = textoEscrito;
/** AAAA-MM-DD, de un día que existe. */
const fecha = z.iso.date();

/** `POST /api/nc-proyecto`: el alta de una no conformidad de proyecto. */
export const altaProyectoSchema = z
  .object({
    idExpediente: idSchema,
    // Los dos cambios los hace el Access al guardar (NCProyectoOperaciones.cls:332-333).
    descripcion: textoEscrito
      .overwrite((v) => v.replaceAll("'", "").replaceAll(";", ":").trim())
      .min(1),
    causa: obligatorio,
    idTipo: idSchema,
    fechaApertura: fecha,
    detectadoPor: z.enum(DETECTADO_POR),
    entidadResponsable: z.enum(ENTIDADES_RESPONSABLES),
    /** El `valor` de una de las personas que se ofrecen; el jefe de proyecto, también. */
    responsableCalidad: obligatorio,
    jefeProyecto: opcional.optional(),
    requiereControlEficacia: z.enum(["Sí", "No"]),
    /** Los dos siguientes solo se guardan con «Sí», y el motivo, solo con «No». */
    fechaPrevistaControlEficacia: opcional.pipe(z.union([z.literal(""), fecha])).optional(),
    controlEficacia: opcional.optional(),
    motivoNoRequiereControlEficacia: opcional.optional(),
    vehiculo: opcional.max(255).optional(),
    concesion: opcional.max(255).optional(),
  })
  .refine((a) => a.requiereControlEficacia !== "No" || a.motivoNoRequiereControlEficacia, {
    path: ["motivoNoRequiereControlEficacia"],
    // También si falla otro campo: se dice todo a la vez.
    when: () => true,
  });
export type AltaProyecto = z.infer<typeof altaProyectoSchema>;
export type CampoAlta = keyof AltaProyecto;

/** Lo que se dice de cada campo que falta o no vale. */
export const MENSAJES_ALTA: Record<CampoAlta, string> = {
  idExpediente: "Elija un expediente",
  descripcion: "Escriba la descripción",
  causa: "Escriba la causa raíz",
  idTipo: "Elija la tipología",
  fechaApertura: "Ponga la fecha de apertura",
  detectadoPor: "Diga quién la ha detectado",
  entidadResponsable: "Elija la entidad responsable",
  responsableCalidad: "Elija el responsable de Calidad",
  jefeProyecto: "Elija un jefe de proyecto de la lista",
  requiereControlEficacia: "Diga si requiere control de eficacia",
  fechaPrevistaControlEficacia: "Ponga una fecha válida",
  controlEficacia: "Escriba un texto",
  motivoNoRequiereControlEficacia: "Escriba el motivo de que no requiera control de eficacia",
  vehiculo: "No puede pasar de 255 caracteres",
  concesion: "No puede pasar de 255 caracteres",
};

/** El 400 de un alta: un mensaje por cada campo que falta o no vale. */
export type RechazoAlta = { error: string; campos: Partial<Record<CampoAlta, string>> };
/** El 201: la no conformidad creada. */
export const altaCreadaSchema = z.object({ id: z.number().int(), codigo: z.string() });
export type AltaCreada = z.infer<typeof altaCreadaSchema>;

/** Una persona que se puede elegir. `valor` es lo que se guarda de ella; `id`, el de la Lanzadera. */
const personaElegibleSchema = z.object({
  id: z.number().int(),
  valor: z.string(),
  nombre: z.string(),
});
export type PersonaElegible = z.infer<typeof personaElegibleSchema>;

/** `GET /api/nc-proyecto/alta/opciones`. */
export const opcionesAltaSchema = z.object({
  tipos: z.array(z.object({ id: z.number().int(), nombre: z.string() })),
  calidad: z.array(personaElegibleSchema),
  jefes: z.array(personaElegibleSchema),
});
export type OpcionesAlta = z.infer<typeof opcionesAltaSchema>;

/** `GET /api/expedientes`: lo que no se indica, no filtra. */
export const consultaExpedientesSchema = z.strictObject({
  /** El identificador, o parte del nemotécnico o del título. */
  q: texto.optional(),
  /** El responsable de Calidad, por su identificador de la Lanzadera. */
  calidad: idSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
});
export type ConsultaExpedientes = z.infer<typeof consultaExpedientesSchema>;

export const expedienteElegibleSchema = z.object({
  id: z.number().int(),
  codexp: z.string(),
  nemotecnico: z.string(),
  titulo: z.string(),
  /** Separadas por «|», como se guardan en la no conformidad. */
  juridicas: z.string(),
  responsableCalidad: personaElegibleSchema.nullable(),
  jefeProyecto: personaElegibleSchema.nullable(),
});
export type ExpedienteElegible = z.infer<typeof expedienteElegibleSchema>;
export const paginaExpedientesSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
  paginas: z.number().int(),
  items: z.array(expedienteElegibleSchema),
});
export type PaginaExpedientes = z.infer<typeof paginaExpedientesSchema>;
