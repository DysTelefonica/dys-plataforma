import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Catalogo, catalogoSchema } from "../shared/catalogo.js";
import { ErrorConfiguracion } from "./config.js";

/** La carpeta `catalogo/` de la aplicación: a la misma distancia de `src/server` y de `dist/server`. */
const CARPETA = fileURLToPath(new URL("../../catalogo/", import.meta.url));

/**
 * Los catálogos activos, leídos y validados al arrancar: uno que falta o no es válido no deja arrancar. El
 * mensaje dice el fichero y los campos, nunca su contenido.
 */
export function cargarCatalogos(
  claves: readonly string[],
  carpeta: string = CARPETA,
): ReadonlyMap<string, Catalogo> {
  return new Map(
    claves.map((clave) => {
      const falla = (motivo: string) =>
        new ErrorConfiguracion(
          `Configuración no válida:\n- CATALOGOS: catalogo/${clave}.json ${motivo}`,
        );
      let datos: unknown;
      try {
        datos = JSON.parse(readFileSync(join(carpeta, `${clave}.json`), "utf8"));
      } catch (error) {
        throw falla(error instanceof SyntaxError ? "no es JSON válido" : "no se puede leer");
      }
      const resultado = catalogoSchema.safeParse(datos);
      if (!resultado.success) {
        const campos = new Set(resultado.error.issues.map((i) => i.path.join(".") || "(raíz)"));
        throw falla(`no cumple el esquema: ${[...campos].slice(0, 10).join(", ")}`);
      }
      if (resultado.data.app !== clave) throw falla("es de otra aplicación (campo app)");
      return [clave, resultado.data] as const;
    }),
  );
}
