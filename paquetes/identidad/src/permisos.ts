import { z } from "zod";

/** Los siete indicadores de permiso por persona y aplicación, en el orden del legacy. */
export const PERMISOS = [
  "EsUsuarioAdministrador",
  "EsUsuarioCalidad",
  "EsUsuarioEconomia",
  "EsUsuarioSecretaria",
  "EsUsuarioTecnico",
  "EsUsuarioSinAcceso",
  "EsUsuarioCalidadAvisos",
] as const;

/** Los siete permisos del legacy por persona y aplicación, con sus nombres de Access. */
export const permisosAplicacionSchema = z.strictObject({
  EsUsuarioAdministrador: z.boolean(),
  EsUsuarioCalidad: z.boolean(),
  EsUsuarioEconomia: z.boolean(),
  EsUsuarioSecretaria: z.boolean(),
  EsUsuarioTecnico: z.boolean(),
  EsUsuarioSinAcceso: z.boolean(),
  EsUsuarioCalidadAvisos: z.boolean(),
});

export type PermisosAplicacion = z.infer<typeof permisosAplicacionSchema>;

export const NINGUN_PERMISO: Readonly<PermisosAplicacion> = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: false,
  EsUsuarioSinAcceso: false,
  EsUsuarioCalidadAvisos: false,
};
