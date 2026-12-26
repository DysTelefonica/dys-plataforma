import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  ErrorAlmacenAnexos,
  type OpcionesGuardar,
  type PuertoAlmacenAnexos,
  tramosDeClave,
} from "./puerto.js";

const codigo = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

/**
 * Adaptador de carpeta del puerto de anexos: `raiz` es la carpeta de la aplicación (en el Access,
 * `TbConfiguracionBackends.RutaDirectorioAplicacion_PROD`) y debajo cuelga `ANEXOS/<id>/<nombre>`. En
 * producción es un volumen montado (carpeta compartida por SMB).
 *
 * - Escribe en un temporal oculto de la MISMA carpeta (`.<uuid>.tmp`, con nombre propio para que un nombre de
 *   255 caracteres quepa) y lo renombra al nombre final: el nombre final nunca existe a medias. Antes de
 *   renombrar vuelca a disco. Ante cualquier fallo borra su temporal y deja lo que hubiera.
 * - No crea la raíz (con un volumen sin montar escribiría dentro del contenedor): si falta, «raiz-inexistente».
 *   Sí crea `ANEXOS/<id>` (como `fso.CreateFolder` del Access, `ExpedienteOperaciones.cls:1568`).
 * - Sin `sobrescribir`, comprueba que no exista justo antes de renombrar; no usa enlaces duros porque SMB no
 *   siempre los admite. Quien llama serializa las altas del mismo expediente (bloqueo de su fila).
 */
export function adaptadorAnexosFs(raiz: string): PuertoAlmacenAnexos {
  async function ruta(clave: string): Promise<string> {
    const tramos = tramosDeClave(clave);
    const info = await stat(raiz).catch(() => null);
    if (!info?.isDirectory()) {
      throw new ErrorAlmacenAnexos(
        "raiz-inexistente",
        "La carpeta de anexos no existe, no está montada o no es una carpeta; no se crea.",
      );
    }
    return join(raiz, ...tramos);
  }

  /**
   * `null` solo si de verdad no existe: un fallo de permisos o de red no puede pasar por un hueco libre. Un nombre
   * que no cabe tampoco existe: en Linux son 255 bytes, y con tildes se pasa con menos letras.
   */
  const mirar = async (destino: string) => {
    try {
      return await stat(destino);
    } catch (error) {
      if (["ENOENT", "ENOTDIR", "ENAMETOOLONG"].includes(codigo(error) ?? "")) return null;
      throw new ErrorAlmacenAnexos("error-lectura", "No se pudo mirar el anexo.", { cause: error });
    }
  };
  const esFichero = async (destino: string) => (await mirar(destino))?.isFile() === true;

  return {
    async existe(clave: string): Promise<boolean> {
      return esFichero(await ruta(clave));
    },

    async leer(clave: string): Promise<{ flujo: Readable; bytes: number }> {
      const destino = await ruta(clave);
      const info = await mirar(destino);
      if (!info?.isFile()) throw new ErrorAlmacenAnexos("no-existe", "El anexo no existe.");
      return { flujo: createReadStream(destino), bytes: info.size };
    },

    async borrar(clave: string): Promise<void> {
      const destino = await ruta(clave);
      try {
        await unlink(destino);
      } catch (error) {
        if (codigo(error) !== "ENOENT") {
          throw new ErrorAlmacenAnexos("error-escritura", "No se pudo borrar el anexo.", {
            cause: error,
          });
        }
      }
    },

    async guardar(
      clave: string,
      contenido: Readable,
      { sobrescribir = false, maxBytes }: OpcionesGuardar = {},
    ): Promise<{ bytes: number }> {
      const destino = await ruta(clave);
      if (!sobrescribir && (await esFichero(destino))) {
        throw new ErrorAlmacenAnexos("ya-existe", "Ya hay un anexo con esa clave.");
      }
      const temporal = join(dirname(destino), `.${randomUUID()}.tmp`);
      let bytes = 0;
      const contador = new Transform({
        transform(trozo: Buffer, _codificacion, siguiente) {
          bytes += trozo.length;
          if (maxBytes !== undefined && bytes > maxBytes) {
            siguiente(
              new ErrorAlmacenAnexos("demasiado-grande", "El anexo supera el tamaño máximo."),
            );
          } else {
            siguiente(null, trozo);
          }
        },
      });
      try {
        await mkdir(dirname(destino), { recursive: true });
        // `flush` vuelca a disco al cerrar, antes de renombrar.
        await pipeline(
          contenido,
          contador,
          createWriteStream(temporal, { flags: "wx", flush: true }),
        );
        if (!sobrescribir && (await esFichero(destino))) {
          throw new ErrorAlmacenAnexos("ya-existe", "Ya hay un anexo con esa clave.");
        }
        await rename(temporal, destino);
        return { bytes };
      } catch (error) {
        await unlink(temporal).catch(() => undefined);
        if (error instanceof ErrorAlmacenAnexos) throw error;
        throw new ErrorAlmacenAnexos("error-escritura", "No se pudo guardar el anexo.", {
          cause: error,
        });
      }
    },
  };
}
