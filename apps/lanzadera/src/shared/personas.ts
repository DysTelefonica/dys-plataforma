import { z } from "zod";
import { permisosAplicacionSchema } from "./permisos.js";

export const CORREO_MAX = 254;
export const NOMBRE_MAX = 200;
export const CONTRASENA_MIN = 12;
export const CONTRASENA_MAX = 200;

export const MENSAJE_CORREO = `El correo no es válido (máximo ${CORREO_MAX} caracteres).`;
export const MENSAJE_NOMBRE = `El nombre es obligatorio y admite hasta ${NOMBRE_MAX} caracteres visibles.`;
export const MENSAJE_CONTRASENA = `La contraseña debe tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres y no puede ser solo espacios.`;
export const MENSAJE_ENLACE =
  "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.";

export const MENSAJE_SIN_MARCAR =
  "Marque al menos un permiso; para quitarlos todos, use «Quitar permisos».";
export const MENSAJE_PERMISOS =
  "Los permisos no son válidos: marque al menos uno por aplicación, no repita aplicaciones y use solo las del catálogo.";

/** Los seis permisos que se marcan en pantalla: `EsUsuarioSinAcceso` no tiene casilla y se guarda siempre «No». */
export const permisosMarcadosSchema = permisosAplicacionSchema
  .omit({ EsUsuarioSinAcceso: true })
  .refine((p) => Object.values(p).some(Boolean), { message: MENSAJE_SIN_MARCAR });
export type PermisosMarcados = z.infer<typeof permisosMarcadosSchema>;

const valorLegacy = z.string().max(2).nullable();
/** Los siete indicadores tal como están guardados («Sí», «No» o sin valor): sin valor y «No» son distintos. */
export const valoresLegacySchema = z.strictObject({
  EsUsuarioAdministrador: valorLegacy,
  EsUsuarioCalidad: valorLegacy,
  EsUsuarioEconomia: valorLegacy,
  EsUsuarioSecretaria: valorLegacy,
  EsUsuarioTecnico: valorLegacy,
  EsUsuarioSinAcceso: valorLegacy,
  EsUsuarioCalidadAvisos: valorLegacy,
});
export type ValoresLegacy = z.infer<typeof valoresLegacySchema>;

/** `anterior` son los valores que la pantalla mostró, o `null` si no había fila. */
export const cambioPermisosSchema = z.strictObject({
  anterior: valoresLegacySchema.nullable(),
  nuevo: permisosMarcadosSchema,
});
export const quitarPermisosSchema = z.strictObject({ anterior: valoresLegacySchema.nullable() });

export const permisosNuevaPersonaSchema = z
  .array(
    z.strictObject({ idAplicacion: z.number().int().positive(), permisos: permisosMarcadosSchema }),
  )
  .max(100)
  .refine((lista) => new Set(lista.map((a) => a.idAplicacion)).size === lista.length);

export const permisosPersonaSchema = z.object({
  aplicaciones: z.array(
    z.object({
      idAplicacion: z.number().int(),
      clave: z.string(),
      nombre: z.string(),
      valores: valoresLegacySchema.nullable(),
    }),
  ),
});
export type PermisosPersona = z.infer<typeof permisosPersonaSchema>;

export const permisosGuardadosSchema = z.object({ permisos: valoresLegacySchema.nullable() });
/** Cuerpo del 409 por cambio concurrente: los valores reales de ahora. */
export const conflictoPermisosSchema = z.object({ actual: valoresLegacySchema.nullable() });

export const altaPersonaSchema = z.object({
  correo: z.string().trim().toLowerCase().max(CORREO_MAX).pipe(z.email()),
  nombre: z
    .string()
    .trim()
    .min(1)
    .max(NOMBRE_MAX)
    .regex(/^\P{C}*$/u),
  permisos: permisosNuevaPersonaSchema.optional(),
});
export type AltaPersona = z.infer<typeof altaPersonaSchema>;

export const personaRegistradaSchema = z.object({
  id: z.number().int(),
  correo: z.string(),
  nombre: z.string(),
});
export type PersonaRegistrada = z.infer<typeof personaRegistradaSchema>;

export const enlaceAccesoSchema = z.object({ token: z.string(), expiraEn: z.string() });
export type EnlaceAcceso = z.infer<typeof enlaceAccesoSchema>;

export const contrasenaValida = (valor: unknown): valor is string =>
  typeof valor === "string" &&
  valor.length >= CONTRASENA_MIN &&
  valor.length <= CONTRASENA_MAX &&
  valor.trim().length > 0;

const textoOpcional = z.string().nullable();
/**
 * Lo que se muestra de una persona, de solo lectura. Las fechas son «año-mes-día»; los textos sin valor, `null`.
 * `administrador` es la persona administradora global; `activado`, la marca del legacy.
 */
const datosDeFicha = {
  nombre: textoOpcional,
  correo: z.string(),
  matricula: textoOpcional,
  telefono: textoOpcional,
  movil: textoOpcional,
  usuarioRed: textoOpcional,
  administrador: z.boolean(),
  activado: z.boolean(),
  fechaAlta: textoOpcional,
  fechaBaja: textoOpcional,
  fechaBloqueo: textoOpcional,
  responsable: textoOpcional,
};
export const fichaPersonaSchema = z.object(datosDeFicha);
export type FichaPersona = z.infer<typeof fichaPersonaSchema>;

/** `permisos` es `null` si la persona no tiene fila en esa aplicación. */
export const perfilSchema = z.object({
  ...datosDeFicha,
  aplicaciones: z.array(
    z.object({
      clave: z.string(),
      nombre: z.string(),
      permisos: permisosAplicacionSchema.nullable(),
    }),
  ),
});
export type Perfil = z.infer<typeof perfilSchema>;
