import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { constants, createWriteStream } from "node:fs";
import { lstat, mkdir, open, readdir, rename, stat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  ErrorAlmacenAnexos,
  type OpcionesGuardar,
  type PuertoAlmacenAnexos,
  type RecepcionAlmacenAnexos,
  tramosDeClave,
} from "./puerto.js";

/** Nombre de un temporal propio: al guardar no se admite, porque `limpiarTemporales` lo borraría. */
const TEMPORAL = /^\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/;
/** Nombres de dispositivo de Windows, con o sin extensión y con espacios antes del punto, como los trata Windows. */
const RESERVADO = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]) *(?:\..*)?$/i;

const codigo = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

/**
 * `null` solo si de verdad no existe: un fallo de permisos o de red no puede pasar por un hueco libre. Un nombre
 * que no cabe tampoco existe: en Linux son 255 bytes, y con tildes se pasa con menos letras.
 */
async function siExiste<T>(mirada: Promise<T>): Promise<T | null> {
  try {
    return await mirada;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ENAMETOOLONG"].includes(codigo(error) ?? "")) return null;
    throw new ErrorAlmacenAnexos("error-lectura", "No se pudo mirar el anexo.", { cause: error });
  }
}

/**
 * Adaptador de carpeta del puerto de anexos: `raiz` es la carpeta de la aplicación (en el Access,
 * `TbConfiguracionBackends.RutaDirectorioAplicacion_PROD`) y debajo cuelga `ANEXOS/<id>/<nombre>`. En
 * producción es un volumen montado (carpeta compartida por SMB).
 *
 * - Escribe en un temporal oculto de la MISMA carpeta (`.<uuid>.tmp`, con nombre propio para que un nombre de
 *   255 caracteres quepa) y lo renombra al nombre final: el nombre final nunca existe a medias. Antes de
 *   renombrar vuelca a disco. Ante cualquier fallo borra su temporal y deja lo que hubiera. `recibir` hace la
 *   primera mitad (el temporal) y `confirmar` o `descartar`, la segunda; `guardar` es `recibir` y `confirmar`.
 * - No crea la raíz (con un volumen sin montar escribiría dentro del contenedor): si falta, «raiz-inexistente».
 *   Sí crea `ANEXOS/<id>` (como `fso.CreateFolder` del Access, `ExpedienteOperaciones.cls:1568`).
 * - Sin `sobrescribir`, comprueba que no exista justo antes de renombrar; no usa enlaces duros porque SMB no
 *   siempre los admite. Quien llama serializa las altas del mismo expediente (bloqueo de su fila).
 * - No pasa por enlaces: si un tramo de la clave lo es, «clave-invalida». La raíz sí puede serlo. Al leer, abre el
 *   fichero sin seguir un enlace en el último tramo y saca el tamaño del mismo fichero abierto.
 * - Al guardar rechaza con «clave-invalida» los nombres que Windows reserva (CON, NUL, COM1…) y el nombre de un
 *   temporal propio, que `limpiarTemporales` borraría. Leer, mirar y borrar siguen admitiendo lo que ya hubiera.
 */
export function adaptadorAnexosFs(raiz: string): PuertoAlmacenAnexos {
  async function ruta(clave: string, paraGuardar = false): Promise<string> {
    const tramos = tramosDeClave(clave);
    if (
      paraGuardar &&
      (TEMPORAL.test(tramos.at(-1) ?? "") || tramos.some((t) => RESERVADO.test(t)))
    ) {
      throw new ErrorAlmacenAnexos("clave-invalida", "El nombre del anexo no se puede guardar.");
    }
    const info = await stat(raiz).catch(() => null);
    if (!info?.isDirectory()) {
      throw new ErrorAlmacenAnexos(
        "raiz-inexistente",
        "La carpeta de anexos no existe, no está montada o no es una carpeta; no se crea.",
      );
    }
    let destino = raiz;
    for (const tramo of tramos) {
      destino = join(destino, tramo);
      const info = await siExiste(lstat(destino));
      if (info?.isSymbolicLink()) {
        throw new ErrorAlmacenAnexos("clave-invalida", "La clave del anexo pasa por un enlace.");
      }
      if (!info) break;
    }
    return join(raiz, ...tramos);
  }

  const mirar = (destino: string) => siExiste(stat(destino));
  const esFichero = async (destino: string) => (await mirar(destino))?.isFile() === true;

  async function recibir(
    clave: string,
    contenido: Readable,
    { sobrescribir = false, maxBytes, sinDatosMs }: OpcionesGuardar = {},
  ): Promise<RecepcionAlmacenAnexos> {
    const destino = await ruta(clave, true);
    if (!sobrescribir && (await esFichero(destino))) {
      throw new ErrorAlmacenAnexos("ya-existe", "Ya hay un anexo con esa clave.");
    }
    const temporal = join(dirname(destino), `.${randomUUID()}.tmp`);
    let bytes = 0;
    let plazo: NodeJS.Timeout | undefined;
    const contador = new Transform({
      transform(trozo: Buffer, _codificacion, siguiente) {
        armarPlazo();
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
    /** Cada trozo recibido reinicia la cuenta: solo corta a quien deja de enviar. */
    function armarPlazo() {
      if (sinDatosMs === undefined) return;
      clearTimeout(plazo);
      plazo = setTimeout(
        () => contador.destroy(new ErrorAlmacenAnexos("sin-datos", "No llegaron datos a tiempo.")),
        sinDatosMs,
      );
    }
    /** Quita el temporal si sigue ahí: no falla y se puede repetir. */
    const descartar = () => unlink(temporal).catch(() => undefined);
    const comoError = (error: unknown) =>
      error instanceof ErrorAlmacenAnexos
        ? error
        : new ErrorAlmacenAnexos("error-escritura", "No se pudo guardar el anexo.", {
            cause: error,
          });
    try {
      await mkdir(dirname(destino), { recursive: true });
      armarPlazo();
      // `flush` vuelca a disco al cerrar, antes de renombrar.
      await pipeline(
        contenido,
        contador,
        createWriteStream(temporal, { flags: "wx", flush: true }),
      );
    } catch (error) {
      await descartar();
      throw comoError(error);
    } finally {
      clearTimeout(plazo);
    }
    return {
      bytes,
      async confirmar() {
        try {
          if (!sobrescribir && (await esFichero(destino))) {
            throw new ErrorAlmacenAnexos("ya-existe", "Ya hay un anexo con esa clave.");
          }
          await rename(temporal, destino);
        } catch (error) {
          await descartar();
          throw comoError(error);
        }
      },
      descartar,
    };
  }

  return {
    async existe(clave: string): Promise<boolean> {
      return esFichero(await ruta(clave));
    },

    async leer(clave: string): Promise<{ flujo: Readable; bytes: number }> {
      const destino = await ruta(clave);
      const noExiste = () => new ErrorAlmacenAnexos("no-existe", "El anexo no existe.");
      // Sin seguir un enlace en el último tramo (donde exista `O_NOFOLLOW`): si se cambió tras mirar la ruta, falla.
      const fichero = await siExiste(
        open(destino, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)),
      ).catch((error: unknown) => {
        throw codigo((error as Error).cause) === "ELOOP"
          ? new ErrorAlmacenAnexos("clave-invalida", "La clave del anexo pasa por un enlace.")
          : error;
      });
      if (!fichero) throw noExiste();
      try {
        // El tamaño sale del fichero abierto: tamaño y contenido son del mismo fichero.
        const info = await siExiste(fichero.stat());
        if (!info?.isFile()) throw noExiste();
        // El flujo cierra el fichero al terminar, fallar o destruirse.
        const flujo = fichero.createReadStream();
        // Uno bloqueado por otro se abre, pero no se lee: se espera a lo primero, cuando aún se puede responder el error.
        if (!(await siExiste(once(flujo, "readable")))) throw noExiste();
        // Ya está leyendo: un fallo antes de que alguien lo consuma no puede quedar sin oyente, que tiraría el proceso.
        flujo.on("error", () => undefined);
        return { flujo, bytes: info.size };
      } catch (error) {
        await fichero.close().catch(() => undefined);
        throw error;
      }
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
      opciones: OpcionesGuardar = {},
    ): Promise<{ bytes: number }> {
      const recepcion = await recibir(clave, contenido, opciones);
      await recepcion.confirmar();
      return { bytes: recepcion.bytes };
    },

    recibir,
  };
}

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Borra los temporales que dejó una caída a mitad de una escritura: solo los del adaptador, por su nombre, y sin
 * cambios desde hace un día, para no tocar una subida en curso. Recorre toda la carpeta sin entrar en enlaces. No
 * lanza: lo que no se puede mirar o borrar se cuenta en `fallidos`.
 */
export async function limpiarTemporales(
  raiz: string,
  ahora = new Date(),
): Promise<{ borrados: number; fallidos: number }> {
  const total = { borrados: 0, fallidos: 0 };
  const recorrer = async (carpeta: string): Promise<void> => {
    try {
      for (const entrada of await readdir(carpeta, { withFileTypes: true })) {
        const ruta = join(carpeta, entrada.name);
        if (entrada.isDirectory()) await recorrer(ruta);
        else if (entrada.isFile() && TEMPORAL.test(entrada.name)) {
          try {
            // `lstat`: no sigue enlaces, y solo se borra un fichero normal.
            const info = await lstat(ruta);
            if (!info.isFile() || ahora.getTime() - info.mtimeMs <= UN_DIA_MS) continue;
            await unlink(ruta);
            total.borrados++;
          } catch (error) {
            // Si ya no está, su subida ha terminado.
            if (codigo(error) !== "ENOENT") total.fallidos++;
          }
        }
      }
    } catch {
      total.fallidos++;
    }
  };
  await recorrer(raiz);
  return total;
}
