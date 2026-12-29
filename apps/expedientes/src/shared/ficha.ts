import { z } from "zod";
import { TIPOS } from "./expedientes.js";

/** Las pestañas de la ficha, en el orden del legacy (FormExpediente), y su clave en `?pestana=`. */
export const PESTANAS = [
  { clave: "general", etiqueta: "General" },
  { clave: "fechas", etiqueta: "Fechas" },
  { clave: "entidades", etiqueta: "Entidades" },
  { clave: "suministradores", etiqueta: "Suministradores" },
  { clave: "anexos", etiqueta: "Anexos" },
  { clave: "hitos", etiqueta: "Hitos" },
  { clave: "modificados", etiqueta: "Modificados" },
] as const;
export type Pestana = (typeof PESTANAS)[number]["clave"];
export const PESTANA_DEFECTO: Pestana = "general";

export const esPestana = (valor: string | null): valor is Pestana =>
  PESTANAS.some((p) => p.clave === valor);

/** El id de la dirección: solo dígitos y dentro del rango de un `integer` de PostgreSQL. */
export const idExpedienteSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().max(2_147_483_647));

/** Un dato de solo lectura con su etiqueta; `largo` es texto libre que ocupa la fila entera. */
export const campoSchema = z.object({
  clave: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(["texto", "largo", "fecha", "euros", "numero"]),
  valor: z.union([z.string(), z.number()]).nullable(),
});
export type Campo = z.infer<typeof campoSchema>;

const dia = z.string().nullable();
const euros = z.number().nullable();

export type NodoSuministrador = {
  id: number;
  suministradorId: number;
  nombre: string;
  nemotecnico: string | null;
  cif: string;
  principal: boolean;
  empresaPropia: boolean;
  descripcion: string | null;
  /** En una UTE, los demás contratistas principales del expediente. */
  socios: string[];
  hijos: NodoSuministrador[];
};

const nodoSchema: z.ZodType<NodoSuministrador> = z.lazy(() =>
  z.object({
    id: z.number().int(),
    suministradorId: z.number().int(),
    nombre: z.string(),
    nemotecnico: z.string().nullable(),
    cif: z.string(),
    principal: z.boolean(),
    empresaPropia: z.boolean(),
    descripcion: z.string().nullable(),
    socios: z.array(z.string()),
    hijos: z.array(nodoSchema),
  }),
);

export const suministradoresSchema = z.object({
  organo: z.string().nullable(),
  nodos: z.array(nodoSchema),
});
export type Suministradores = z.infer<typeof suministradoresSchema>;

/** Los ids de los combos y los valores crudos de la cabecera que necesita el modo de edición. */
export const edicionSchema = z.object({
  idgradoclasificacion: z.number().int().nullable(),
  idorganocontratacion: z.number().int().nullable(),
  idejercito: z.number().int().nullable(),
  idoficinaprograma: z.number().int().nullable(),
  idresponsablecalidad: z.number().int().nullable(),
  idresponsableseguridad: z.number().int().nullable(),
  agedysaplica: z.string().nullable(),
  agedysgenerico: z.string().nullable(),
  postagedo: z.string().nullable(),
  aplicaestado: z.string().nullable(),
  garantiameses: z.string().nullable(),
  ordinal: z.string().nullable(),
});
export type Edicion = z.infer<typeof edicionSchema>;

const entidadVinculoSchema = z.object({
  id: z.number().int(),
  catalogoId: z.number().int(),
  nombre: z.string(),
});

export const responsableCalidadSeguridadSchema = z.object({
  id: z.number().int(),
  idUsuario: z.number().int(),
  nombre: z.string(),
  esPrincipal: z.boolean(),
});
export type ResponsableCalidadSeguridad = z.infer<typeof responsableCalidadSeguridadSchema>;

export const fichaSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  titulo: z.string(),
  estado: z.string().nullable(),
  tipo: z.enum(TIPOS).nullable(),
  general: z.array(campoSchema),
  fechas: z.array(campoSchema),
  entidades: z.object({
    pecal: z.array(z.string()),
    cpvs: z.array(z.string()),
    lugares: z.array(z.string()),
    comerciales: z.array(z.string()),
    racs: z.array(z.object({ nombre: z.string(), correo: z.string().nullable() })),
    responsables: z.array(
      z.object({
        id: z.number().int(),
        nombre: z.string(),
        jefeProyecto: z.boolean(),
        avisos: z.boolean(),
      }),
    ),
    responsablesCalidad: z.array(responsableCalidadSeguridadSchema),
    responsablesSeguridad: z.array(responsableCalidadSeguridadSchema),
    anualidades: z.array(
      z.object({
        anio: z.number().int().nullable(),
        biiva: euros,
        biipsi: euros,
        biigic: euros,
        biexenta: euros,
        presupuesto: z.number(),
      }),
    ),
    /** Vínculos con sus ids y `esPreventa` para la edición de la pestaña Entidades. */
    detalle: z.object({
      pecal: z.array(entidadVinculoSchema),
      cpvs: z.array(entidadVinculoSchema),
      lugares: z.array(entidadVinculoSchema),
      comerciales: z.array(entidadVinculoSchema),
      racs: z.array(entidadVinculoSchema.extend({ correo: z.string().nullable() })),
      responsables: z.array(
        z.object({
          id: z.number().int(),
          usuarioId: z.number().int(),
          nombre: z.string(),
          esPreventa: z.boolean(),
          jefeProyecto: z.boolean(),
          avisos: z.boolean(),
        }),
      ),
    }),
  }),
  suministradores: suministradoresSchema,
  hitos: z.array(
    z.object({
      id: z.number().int(),
      descripcion: z.string().nullable(),
      fecha: dia,
      /** El valor exacto de `FechaHito` (`YYYY-MM-DDTHH:MM:SS`): con él se identifica el hito en la baja. */
      instante: dia,
      finGarantia: dia,
      importe: euros,
    }),
  ),
  modificados: z.array(
    z.object({
      id: z.number().int(),
      numero: z.string().nullable(),
      firma: dia,
      fin: dia,
      descripcion: z.string().nullable(),
    }),
  ),
  edicion: edicionSchema,
});
export type Ficha = z.infer<typeof fichaSchema>;
