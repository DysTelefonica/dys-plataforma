import { finished } from "node:stream";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
  tramosDeClave,
} from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { MAX_BYTES_ANEXO } from "../shared/anexos-publicacion.js";

/** Extra bytes allowed for form fields alongside the uploaded file. */
const RESTO_DEL_FORMULARIO = 1024 * 1024;
/** Maximum concurrent buffered multipart uploads to bound memory usage. */
const MAX_SUBIDAS_SIMULTANEAS = 3;

export const SIN_ALMACEN_ANEXOS =
  "El almacenamiento de anexos no está disponible en esta instalación.";
const DEMASIADAS_SUBIDAS =
  "Se están subiendo otros ficheros en este momento. Espere unos segundos e inténtelo de nuevo.";
const PETICION_MULTIPART_INVALIDA = "La petición multipart no es válida.";

export type CarpetaAnexos = {
  raiz?: string;
  almacen: PuertoAlmacenAnexos;
  maxBytes: number;
};

let subidasActivas = 0;

/** Creates a storage folder wrapper from a filesystem root or an injected port (used in tests). */
export function crearCarpetaAnexos(opciones: {
  raiz?: string;
  almacen?: PuertoAlmacenAnexos;
  maxBytes?: number;
}): CarpetaAnexos | undefined {
  const maxBytes = opciones.maxBytes ?? MAX_BYTES_ANEXO;
  if (opciones.almacen) {
    return { raiz: opciones.raiz, almacen: opciones.almacen, maxBytes };
  }
  if (!opciones.raiz) return undefined;
  return { raiz: opciones.raiz, almacen: adaptadorAnexosFs(opciones.raiz), maxBytes };
}

/**
 * Registers a native `multipart/form-data` parser using Node's built-in `FormData`
 * without adding external multipart dependencies, mirroring `apps/no-conformidades`.
 */
export function registrarParserMultipart(
  app: FastifyInstance,
  maxBytes: number = MAX_BYTES_ANEXO,
): void {
  app.addHook("onRequest", async ({ headers }, reply) => {
    if (!headers["content-type"]?.startsWith("multipart/form-data")) return;
    if (subidasActivas >= MAX_SUBIDAS_SIMULTANEAS) {
      return reply.code(503).send({ error: DEMASIADAS_SUBIDAS });
    }
    subidasActivas += 1;
    finished(reply.raw, () => {
      subidasActivas = Math.max(0, subidasActivas - 1);
    });
  });

  app.addContentTypeParser(
    "multipart/form-data",
    { parseAs: "buffer", bodyLimit: maxBytes + RESTO_DEL_FORMULARIO },
    async ({ headers }: { headers: { "content-type"?: string } }, cuerpo: Buffer<ArrayBuffer>) => {
      const contentType = headers["content-type"] ?? "";
      try {
        return await new Response(cuerpo, { headers: { "content-type": contentType } }).formData();
      } catch {
        throw Object.assign(new Error(PETICION_MULTIPART_INVALIDA), { statusCode: 400 });
      }
    },
  );
}

/** Extracts a trimmed string field from a FormData payload. */
export function textoDeFormulario(form: FormData, campo: string): string {
  const valor = form.get(campo);
  return typeof valor === "string" ? valor.trim() : "";
}

/** Extracts a non-empty uploaded File from a FormData payload. */
export function ficheroDeFormulario(form: FormData, campo: string): File | undefined {
  const valor = form.get(campo);
  return valor instanceof File && valor.name.trim() !== "" ? valor : undefined;
}

/** Parses an optional boolean flag ("true", "1", "si", "sí") from a FormData payload. */
export function booleanoDeFormulario(form: FormData, campo: string): boolean {
  const texto = textoDeFormulario(form, campo).toLowerCase();
  return texto === "true" || texto === "1" || texto === "si" || texto === "sí";
}

/** Ensures an annex filename is a single safe path segment without directories or traversal. */
export function claveAnexoSegura(nombreArchivo: string): string {
  const limpio = nombreArchivo.trim();
  const tramos = tramosDeClave(limpio);
  if (tramos.length !== 1) {
    throw new ErrorAlmacenAnexos("clave-invalida", "El nombre del anexo contiene una carpeta.");
  }
  return tramos[0] ?? limpio;
}
