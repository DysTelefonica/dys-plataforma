import { open, readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { type EntregaE2E, ErrorEntregaE2E, type PuertoEntregaE2E } from "./puerto.js";

/** Un nombre simple `.json`: no empieza por punto, sin separadores ni `..`. */
const NOMBRE_VALIDO = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.json$/;

function esNoExiste(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function esExiste(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "EEXIST";
}

/**
 * Adaptador de carpeta del puerto de entrega: escribe en `directorio` (un volumen hoy), calcado del
 * drainer del legacy `Copy-JsonToFolder` (`00_Automatizacion/bats/vbs/E2E_ProcesarCola.ps1:132-156`,
 * con el borrado ante fallo de `:303-312`): escritura DIRECTA al nombre final, sin temporal ni
 * renombrado, UTF-8 sin BOM y exactamente el texto dado. El verificador de E2E solo lee
 * `[TEST_]<ID>_<Ord>_<ts>.json` y el hook procesa el fichero cuando aparece, igual que con el legacy.
 *
 * - Creación exclusiva (`wx`): nunca sobrescribe, y no hay carrera entre «existe» y «escribe».
 * - Si ya existe: mismos bytes → termina bien sin escribir (idempotente); otros → error y el fichero
 *   queda intacto.
 * - Si la escritura falla después de crear el fichero, se borra ESE fichero (lo creamos nosotros) y se
 *   relanza; un fichero que no creamos nunca se borra.
 * - NO crea la carpeta (a diferencia del legacy, que sí): decisión de la web, porque con un volumen de
 *   Docker sin montar acabaría escribiendo dentro del contenedor, donde E2E no lo ve. Si falta, falla.
 */
export function adaptadorEntregaCarpeta(directorio: string): PuertoEntregaE2E {
  return {
    async entregar({ nombre, contenido }: EntregaE2E): Promise<void> {
      if (typeof nombre !== "string" || !NOMBRE_VALIDO.test(nombre) || nombre.includes("..")) {
        throw new Error(
          `Nombre de fichero no válido para E2E: debe ser un nombre simple que termine en .json, sin rutas ni «..» (${JSON.stringify(nombre)}).`,
        );
      }
      const info = await stat(directorio).catch((error: unknown) => {
        if (esNoExiste(error)) return null;
        throw error;
      });
      if (!info?.isDirectory()) {
        throw new ErrorEntregaE2E(
          "carpeta-inexistente",
          "La carpeta de entrada de E2E no existe, no está montada o no es una carpeta; no se crea.",
        );
      }

      const bytes = Buffer.from(contenido, "utf8");
      const destino = join(directorio, nombre);

      let fichero: Awaited<ReturnType<typeof open>>;
      try {
        fichero = await open(destino, "wx");
      } catch (error) {
        if (!esExiste(error)) throw error;
        const existente = await readFile(destino);
        if (existente.equals(bytes)) return;
        throw new ErrorEntregaE2E(
          "fichero-distinto",
          `El fichero ${nombre} ya existe en la carpeta de entrada de E2E con otros bytes; no se sobrescribe.`,
        );
      }
      try {
        try {
          await fichero.writeFile(bytes);
        } finally {
          await fichero.close();
        }
      } catch (error) {
        await unlink(destino).catch(() => undefined);
        throw new ErrorEntregaE2E(
          "escritura-parcial",
          `No se pudo escribir ${nombre} en la carpeta de entrada de E2E; se ha borrado el fichero incompleto.`,
          { cause: error },
        );
      }
    },
  };
}
