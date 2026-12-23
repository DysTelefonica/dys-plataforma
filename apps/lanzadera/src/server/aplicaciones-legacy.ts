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

/** Se valida al importar el módulo: un fichero malo impide arrancar. */
export const APLICACIONES_LEGACY: readonly AplicacionLegacy[] = validarAplicaciones(
  JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "config", "aplicaciones.json"), "utf8"),
  ),
);
