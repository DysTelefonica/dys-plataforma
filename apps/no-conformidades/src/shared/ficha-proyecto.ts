import { z } from "zod";
import { type EstadoNc, TITULOS_ESTADO } from "./estado.js";

/** Los estados que el Access guarda en una acción correctiva y en una tarea (Entorno.cls:184-188 y 267-272). */
export const ESTADOS_ACCION = [
  "SINACCIONES",
  "PTEREREGULARIZAR",
  "PTEREPLANIFICAR",
  "FINALIZADA",
  "ACTIVA",
  "REGISTRADA",
] as const;
export const ESTADOS_TAREA = [
  "IRREGULAR",
  "REGISTRADA",
  "FINALIZADA",
  "PTEREPLANIFICAR",
  "ACTIVA",
] as const;

/** Los títulos del Access (Entorno.cls:240-244). */
export const TITULOS_TAREA: Record<(typeof ESTADOS_TAREA)[number], string> = {
  ACTIVA: "Activa",
  FINALIZADA: "Finalizada",
  PTEREPLANIFICAR: "Pendiente de replanificar",
  IRREGULAR: "Estado irregular",
  REGISTRADA: "Registrada",
};

const id = z.number().int();
export const estado = z.enum(Object.keys(TITULOS_ESTADO) as EstadoNc[]);
/** AAAA-MM-DD. */
export const fecha = z.string().nullable();
/** Vacío si no hay dato. */
export const texto = z.string();

/** Solo los datos: el fichero no se abre desde aquí. */
export const documentoSchema = z.object({ id, titulo: texto, archivo: texto });

const comunesAccion = {
  id,
  numero: z.number().int().nullable(),
  texto,
  responsable: texto,
  inicio: fecha,
  finPrevisto: fecha,
  finReal: fecha,
  notas: texto,
  /** Cuántas entradas tiene su histórico. */
  cambios: z.number().int(),
};

/** Las pestañas a las que les puede faltar algo. */
export const PESTANAS_POR_COMPLETAR = ["general", "acciones", "eficacia"] as const;

/** Lo que tienen igual la ficha de una NC de proyecto y la de una de auditoría. */
export const comunesFicha = {
  /** Las que el Access marca con otro color. Vacío para un técnico, y si está cerrada o borrada. */
  porCompletar: z.array(z.enum(PESTANAS_POR_COMPLETAR)),
  acciones: z.array(
    z.object({
      ...comunesAccion,
      estado: z.enum(ESTADOS_ACCION),
      tareas: z.array(
        z.object({
          ...comunesAccion,
          estado: z.enum(ESTADOS_TAREA),
          documentos: z.array(documentoSchema),
        }),
      ),
    }),
  ),
  /** `null` si la pestaña no se abre: no requiere control de eficacia y quien mira no es un técnico. */
  eficacia: z
    .object({
      prevista: fecha,
      control: texto,
      fecha,
      resultado: texto,
      /** «Sí», «No» o vacío. */
      conforme: texto,
    })
    .nullable(),
  replanificaciones: z.array(
    z.object({
      id,
      numeroAccion: z.number().int().nullable(),
      numeroTarea: z.number().int().nullable(),
      accion: texto,
      tarea: texto,
      fecha,
      antes: fecha,
      despues: fecha,
      observaciones: texto,
    }),
  ),
  notas: texto,
  /** Los de la NC y los de sus tareas. */
  documentos: z.array(
    documentoSchema.extend({
      /** Solo en uno que era de una tarea que ya no existe: se quedó en la NC. */
      deTareaEliminada: z.literal(true).optional(),
    }),
  ),
};

/**
 * `GET /api/nc-proyecto/:id`: la ficha entera. En una vinculada, el Access enseña una parte de la original: causa,
 * tipo, entidad responsable, vehículo, si requiere control y por qué no, fechas de cierre, `porCompletar`, `acciones`,
 * `eficacia`, `notas`, `documentos` y `replanificaciones`. Lo demás es suyo, también `estado`: el que se ve es el de
 * `original`, salvo que esté borrada.
 */
export const fichaNcSchema = z.object({
  id,
  codigo: texto,
  estado,
  /** Solo en una vinculada: la original, con su estado; si está borrada, el que tendría si no lo estuviera. */
  original: z
    .object({
      id,
      codigo: texto,
      estado,
      borrada: z.boolean().optional(),
      /** Ella también lo está de otra: sus tareas no se cambian ni admiten documentos. */
      vinculada: z.boolean().optional(),
    })
    .nullable(),
  general: z.object({
    expediente: texto,
    juridica: texto,
    descripcion: texto,
    causa: texto,
    tipo: texto,
    entidadResponsable: texto,
    detectadoPor: texto,
    responsableCalidad: texto,
    jefeProyecto: texto,
    vehiculo: texto,
    concesion: texto,
    /** Los avisos no le llegan a un técnico. */
    riesgos: z.array(
      z.object({
        codigo: texto,
        descripcion: texto,
        retirado: z.boolean().optional(),
        /** No es de la última edición del expediente, contando todos sus proyectos. */
        otraEdicion: z.boolean().optional(),
      }),
    ),
    apertura: fecha,
    cierrePrevisto: fecha,
    cierre: fecha,
    /** «Sí», «No» o vacío. */
    requiereControl: texto,
    /** Solo si no requiere control de eficacia. */
    motivoNoRequiere: texto,
  }),
  ...comunesFicha,
  /** `null` si no está borrada o si quien mira no puede verlo: la pestaña no se abre. */
  motivoBorrado: z.string().nullable(),
});
export type FichaNc = z.infer<typeof fichaNcSchema>;

/** `GET /api/nc-proyecto/:id/riesgos`: los del expediente que se pueden asociar (`candidato`) y los ya asociados. */
export const riesgosExpedienteSchema = z.object({
  /** Por qué no puede haber candidatos: sin expediente, o sin proyectos con ediciones. */
  falta: z.enum(["expediente", "ediciones"]).nullable(),
  items: z.array(
    z.object({
      ...{ id, codigo: texto, descripcion: texto },
      ...{ candidato: z.boolean(), asociado: z.boolean(), retirado: z.boolean() },
      /** Sin expediente no se sabe: `false`. */
      otraEdicion: z.boolean(),
    }),
  ),
});
export type RiesgosExpediente = z.infer<typeof riesgosExpedienteSchema>;

/** El histórico de cambios de una NC, de una acción o de una tarea, del más antiguo al más reciente. */
export const historialSchema = z.array(
  z.object({
    id,
    titulo: texto,
    /** AAAA-MM-DDTHH:MM:SS, la hora que guardó el Access. */
    fecha,
    usuario: texto,
    lineas: z.array(z.string()),
  }),
);
export type Historial = z.infer<typeof historialSchema>;
