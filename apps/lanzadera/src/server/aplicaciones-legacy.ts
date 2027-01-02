import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/**
 * Qué `idaplicacion` del legacy es cada aplicación de la web. Los ids no están en la lógica: viven en
 * `config/aplicaciones.json` (la imagen lo incluye). Un id que no esté en el fichero no se muestra ni se cuenta.
 */
const aplicacionesSchema = z
  .array(z.strictObject({ clave: z.string().min(1), idaplicacion: z.number().int().positive() }))
  .superRefine((lista, ctx) => {
    for (const campo of ["clave", "idaplicacion"] as const) {
      const vistos = new Set<unknown>();
      for (const a of lista) {
        if (vistos.has(a[campo])) {
          ctx.addIssue({ code: "custom", message: `${campo} repetido: ${a[campo]}` });
        }
        vistos.add(a[campo]);
      }
    }
  });

export type AplicacionLegacy = z.infer<typeof aplicacionesSchema>[number];

export const validarAplicaciones = (datos: unknown): AplicacionLegacy[] =>
  aplicacionesSchema.parse(datos);

type Unificada = {
  clave: string;
  otra: string;
  nombre: string;
  descripcion: string;
  otraAbre: boolean;
};

/**
 * Parejas de aplicaciones del Access que en la web son una sola. `clave` la representa en el menú y en la puerta; `otra`
 * no se enseña. Los permisos siguen siendo dos filas del legacy, y así se administran. `otraAbre` dice si el permiso de
 * la segunda también deja entrar: en HPS no, porque quien solo tiene Solicitudes HPS no puede ver las habilitaciones.
 */
export const APLICACIONES_UNIFICADAS: readonly Unificada[] = [
  {
    clave: "agedys-tec",
    otra: "agedys-eco",
    nombre: "AGEDYS",
    descripcion: "Gestión técnica y económica de programas",
    otraAbre: true,
  },
  {
    clave: "hps",
    otra: "solicitudes-hps",
    nombre: "HPS",
    descripcion: "Habilitaciones de seguridad y sus solicitudes",
    otraAbre: false,
  },
];

/** Claves cuyo permiso abre una aplicación, por orden de preferencia. */
export function clavesQueAbren(clave: string): readonly string[] {
  const unificada = APLICACIONES_UNIFICADAS.find((u) => u.clave === clave);
  return unificada?.otraAbre ? [clave, unificada.otra] : [clave];
}

/** Se valida al importar el módulo: un fichero malo impide arrancar. */
export const APLICACIONES_LEGACY: readonly AplicacionLegacy[] = validarAplicaciones(
  JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "config", "aplicaciones.json"), "utf8"),
  ),
);
