import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Catalogo, catalogoSchema } from "../shared/catalogo.js";
import { CLAVE_APLICACION, ErrorConfiguracion } from "./config.js";

/** La carpeta `catalogo/` de la aplicación: a la misma distancia de `src/server` y de `dist/server`. */
const CARPETA = fileURLToPath(new URL("../../catalogo/", import.meta.url));

/**
 * Todos los `<clave>.json` de la carpeta, leídos y validados al arrancar: uno que no es válido no deja arrancar. El
 * mensaje dice el fichero y los campos, nunca su contenido. Sin ficheros no hay catálogos.
 */
export function cargarCatalogos(carpeta: string = CARPETA): ReadonlyMap<string, Catalogo> {
  const ficheros = readdirSync(carpeta)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return new Map(
    ficheros.map((fichero) => {
      const falla = (motivo: string) =>
        new ErrorConfiguracion(`Catálogo no válido: catalogo/${fichero} ${motivo}`);
      const clave = fichero.slice(0, -".json".length);
      if (!CLAVE_APLICACION.test(clave)) throw falla("no se llama como una clave de aplicación");
      let datos: unknown;
      try {
        datos = JSON.parse(readFileSync(join(carpeta, fichero), "utf8"));
      } catch {
        throw falla("no es JSON válido");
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
