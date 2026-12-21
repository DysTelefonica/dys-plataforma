import { z } from "zod";

/*
 * Contratos compartidos de la pestaña Entidades editable (`Form_FormExpedienteEntidades` y
 * `Form_FormExpedientesResponsables`): opciones de catálogo, cuerpos de alta/edición y mensajes de
 * validación literales del legacy.
 */

const idPositivo = z.number().int().positive().max(2_147_483_647);

export const MENSAJES_ENTIDADES_FICHA = {
  soloPerfil: "Solo las personas tramitadoras pueden modificar las entidades del expediente.",
  comercialNoEncontrado: "No aparece ese comercial en el repositorio",
  cpvNoEncontrado: "Se ha elegido un CPV no registrado previamente",
  lugarNoEncontrado:
    "Se ha elegido un Lugar de Ejecución que parece no estar registrado previamente",
  pecalNoEncontrado: "Se ha elegido una PECAL que parece no estar registrada previamente",
  racNoEncontrado: "Se ha elegido un RAC que parece no estar registrado previamente",
  // `AbrirEditorResponsable`, Form_FormExpedienteEntidades.cls:1483.
  usuarioNoIndicado: "No se ha indicado el usuario del responsable",
  usuarioNoEncontrado: "El usuario indicado no existe.",
  responsableDuplicado: "Ese usuario ya es responsable de este expediente.",
  responsableNoEncontrado: "Responsable no encontrado en este expediente.",
  anioObligatorio: "Se ha de incluir el año",
  importeObligatorio: "Se ha de incluir alguno de los cuatro importes",
  anioNoValido: "El año indicado no es válido.",
} as const;

export const opcionCatalogoSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
});
export type OpcionCatalogo = z.infer<typeof opcionCatalogoSchema>;

export const opcionRacSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  correo: z.string().nullable(),
});
export type OpcionRac = z.infer<typeof opcionRacSchema>;

export const opcionesEntidadesFichaSchema = z.object({
  comerciales: z.array(opcionCatalogoSchema),
  cpvs: z.array(opcionCatalogoSchema),
  lugares: z.array(opcionCatalogoSchema),
  pecal: z.array(opcionCatalogoSchema),
  racs: z.array(opcionRacSchema),
  usuarios: z.array(opcionCatalogoSchema),
});
export type OpcionesEntidadesFicha = z.infer<typeof opcionesEntidadesFichaSchema>;

export const altaComercialSchema = z.strictObject({ idComercial: idPositivo });
export const altaCpvSchema = z.strictObject({ idCpv: idPositivo });
export const altaLugarSchema = z.strictObject({ idLugar: idPositivo });
export const altaPecalSchema = z.strictObject({ idPecal: idPositivo });
export const altaRacSchema = z.strictObject({ idRac: idPositivo });

export const altaResponsableSchema = z.strictObject({
  // Sin usuario no se asigna a nadie: lo rechaza el servidor con el mensaje del legacy (409).
  idUsuario: idPositivo.nullish(),
  esPreventa: z.boolean().default(false),
  esJefeProyecto: z.boolean().default(false),
  correoSiempre: z.boolean().default(false),
});
export type AltaResponsable = z.infer<typeof altaResponsableSchema>;

export const editarResponsableSchema = z
  .strictObject({
    esPreventa: z.boolean().optional(),
    esJefeProyecto: z.boolean().optional(),
    correoSiempre: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.esPreventa !== undefined || v.esJefeProyecto !== undefined || v.correoSiempre !== undefined,
    { message: "Debe indicar al menos un campo para actualizar." },
  );
export type EditarResponsable = z.infer<typeof editarResponsableSchema>;

export const altaAnualidadSchema = z.strictObject({
  anio: z.number().int().min(1900).max(9999).nullish(),
  biiva: z.number().finite().nullish(),
  biipsi: z.number().finite().nullish(),
  biigic: z.number().finite().nullish(),
  biexenta: z.number().finite().nullish(),
});
export type AltaAnualidad = z.infer<typeof altaAnualidadSchema>;

export const anioParametroSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1900).max(9999));
