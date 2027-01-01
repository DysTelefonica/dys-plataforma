import { once } from "node:events";
import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyReply } from "fastify";

/** Read only: nothing here can write or delete. */
export type AlmacenAdjuntos = Pick<PuertoAlmacenAnexos, "leer">;

const SIN_CARPETA =
  "Ahora no se pueden descargar documentos porque su carpeta no está disponible en el servidor.";
const SIN_FICHERO = "El fichero de este documento no está en la carpeta de documentos de Condor.";
const NO_LEIDO =
  "No se ha podido leer el fichero de este documento. Vuelva a intentarlo más tarde.";

/** The Access only stores file names (`AdjuntosServicio.cls:65`), but an old row could have a path. */
export const sinCarpetas = (nombre: string) => nombre.replace(/^.*[\\/]/s, "");

/** Device names of Windows: the port refuses them when saving, but not when reading. */
const RESERVADO = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]) *(?:\..*)?$/i;

/** The port refuses any other name that is not a plain file name, and does not follow links. */
async function leer(almacen: AlmacenAdjuntos, fichero: string) {
  if (RESERVADO.test(fichero)) throw new ErrorAlmacenAnexos("clave-invalida", "Reserved name.");
  const leido = await almacen.leer(fichero);
  // A locked file opens but fails at its first read: wait for it, while the answer can still be an error.
  await once(leido.flujo, "readable").catch((cause) => {
    throw new ErrorAlmacenAnexos("error-lectura", "First read failed.", { cause });
  });
  return leido;
}

/** RFC 5987: everything outside `attr-char` is encoded, so no name can break the header. */
const codificar = (nombre: string) =>
  encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

/** Sends a document of the only folder of Condor (`Entorno.cls:316` at 26be0a2), always as a download. */
export async function descargar(
  reply: FastifyReply,
  almacen: AlmacenAdjuntos | undefined,
  nombreGuardado: string,
) {
  if (!almacen) return reply.code(503).send({ error: SIN_CARPETA });
  const fichero = sinCarpetas(nombreGuardado);
  let leido: Awaited<ReturnType<AlmacenAdjuntos["leer"]>>;
  try {
    leido = await leer(almacen, fichero);
  } catch (error) {
    if (!(error instanceof ErrorAlmacenAnexos)) throw error;
    if (error.causa === "no-existe" || error.causa === "clave-invalida")
      return reply.code(404).send({ error: SIN_FICHERO });
    // The log keeps the type and code of an error, not its message, which has the path.
    reply.log.error({ err: error }, "Document could not be read");
    return error.causa === "raiz-inexistente"
      ? reply.code(503).send({ error: SIN_CARPETA })
      : reply.code(502).send({ error: NO_LEIDO });
  }
  return reply
    .header("Content-Type", "application/octet-stream")
    .header("Content-Disposition", `attachment; filename*=UTF-8''${codificar(fichero)}`)
    .header("Content-Length", leido.bytes)
    .send(leido.flujo);
}
