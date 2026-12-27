import { z } from "zod";
import { idSchema, texto } from "./nc-proyecto.js";
import { textoEscrito } from "./texto.js";

/** Las dos listas fijas de la ficha del Access, con su errata: «Provedor» es lo que se guarda. */
export const DETECTADO_POR = ["Cliente", "RAC", "Provedor", "Telefónica"] as const;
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
export type AltaCreada = { id: number; codigo: string };

/** Una persona que se puede elegir. `valor` es lo que se guarda de ella; `id`, el de la Lanzadera. */
export type PersonaElegible = { id: number; valor: string; nombre: string };

/** `GET /api/nc-proyecto/alta/opciones`. */
export type OpcionesAlta = {
  tipos: { id: number; nombre: string }[];
  calidad: PersonaElegible[];
  jefes: PersonaElegible[];
};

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

export type ExpedienteElegible = {
  id: number;
  codexp: string;
  nemotecnico: string;
  titulo: string;
  /** Separadas por «|», como se guardan en la no conformidad. */
  juridicas: string;
  responsableCalidad: PersonaElegible | null;
  jefeProyecto: PersonaElegible | null;
};
export type PaginaExpedientes = {
  total: number;
  page: number;
  size: number;
  paginas: number;
  items: ExpedienteElegible[];
};
