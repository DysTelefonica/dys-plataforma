import { finished } from "node:stream";
import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyReply } from "fastify";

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
  return almacen.leer(`ANEXOS/${fichero}`);
}

/** RFC 5987: everything outside `attr-char` is encoded, so no name can break the header. */
const codificar = (nombre: string) =>
  encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

type Descarga = {
  recurso: { type: "adjunto" | "peticion"; id: number };
  /** Identifiers for the audit, never names. */
  origen?: { solicitud: number };
  /** As stored in the database, or why there is none. */
  documento: { nombre: string } | { error: string };
};

/**
 * Sends a document of the only folder of Condor, `ANEXOS` (`Entorno.cls:316` at 26be0a2), always as a download. Every attempt
 * is audited once; a served one when its file closes, so a cut download counts as failed.
 */
export async function descargar(
  { observability }: FastifyInstance,
  reply: FastifyReply,
  almacen: AlmacenAdjuntos | undefined,
  { recurso, origen, documento }: Descarga,
) {
  const anotar = (fallo?: { status_code?: number; causa?: string; codigo?: string }) =>
    observability.audit({
      action: "documento.download",
      outcome: fallo ? "failure" : "success",
      resource: { type: recurso.type, id: String(recurso.id) },
      message: fallo ? "Document download failed" : "Document downloaded",
      details: { ...origen, ...fallo },
    });
  const rechazar = (status_code: 404 | 502 | 503, error: string, causa?: string) => {
    anotar({ status_code, causa });
    return reply.code(status_code).send({ error });
  };
  if ("error" in documento) return rechazar(404, documento.error);
  if (!almacen) return rechazar(503, SIN_CARPETA);
  const fichero = sinCarpetas(documento.nombre);
  let leido: Awaited<ReturnType<AlmacenAdjuntos["leer"]>>;
  try {
    leido = await leer(almacen, fichero);
  } catch (error) {
    if (!(error instanceof ErrorAlmacenAnexos)) throw error;
    const { causa } = error;
    if (causa === "no-existe" || causa === "clave-invalida")
      return rechazar(404, SIN_FICHERO, causa);
    // The log keeps the type and code of an error, not its message, which has the path.
    reply.log.error({ err: error }, "Document could not be read");
    return causa === "raiz-inexistente"
      ? rechazar(503, SIN_CARPETA, causa)
      : rechazar(502, NO_LEIDO, causa);
  }
  finished(leido.flujo, (error) => anotar(error ? { codigo: error.code } : undefined));
  return reply
    .header("Content-Type", "application/octet-stream")
    .header("Content-Disposition", `attachment; filename*=UTF-8''${codificar(fichero)}`)
    .header("Content-Length", leido.bytes)
    .send(leido.flujo);
}
