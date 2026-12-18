import { open, readFile, rename, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { EntregaE2E, PuertoEntregaE2E } from "./puerto.js";

/** Un nombre simple `.json`: no empieza por punto (así nunca choca con un temporal), sin separadores ni `..`. */
const NOMBRE_VALIDO = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.json$/;

/**
 * Nombre del temporal, acordado con SANEAMIENTO y Automatización: `<nombre>.tmp` en la MISMA carpeta
 * (así el renombrado es atómico) y el hook de E2E solo recoge `.json`. Un temporal que quedara de una
 * ejecución cortada se sobrescribe en el reintento.
 */
function nombreTemporal(nombre: string): string {
  return `${nombre}.tmp`;
}

function esNoExiste(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

/**
 * Adaptador de carpeta del puerto de entrega: escribe en `directorio` (un volumen hoy). No crea la
 * carpeta (si falta, falla) y no escribe fuera de ella. UTF-8 sin BOM, exactamente el texto dado:
 * temporal en la misma carpeta, `fsync` y renombrado, así el fichero final nunca aparece a medias.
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
        throw new Error("La carpeta de entrada de E2E no existe o no es una carpeta.");
      }

      const bytes = Buffer.from(contenido, "utf8");
      const destino = join(directorio, nombre);

      let existente: Buffer | null = null;
      try {
        existente = await readFile(destino);
      } catch (error) {
        if (!esNoExiste(error)) throw error;
      }
      if (existente) {
        if (existente.equals(bytes)) return;
        throw new Error(
          `El fichero ${nombre} ya existe en la carpeta de entrada de E2E con otros bytes; no se sobrescribe.`,
        );
      }

      const temporal = join(directorio, nombreTemporal(nombre));
      try {
        const fichero = await open(temporal, "w");
        try {
          await fichero.writeFile(bytes);
          await fichero.sync();
        } finally {
          await fichero.close();
        }
        await rename(temporal, destino);
      } catch (error) {
        await unlink(temporal).catch(() => undefined);
        throw error;
      }
    },
  };
}
