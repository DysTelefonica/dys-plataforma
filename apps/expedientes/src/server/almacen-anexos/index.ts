import { adaptadorAnexosFs, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { ConfigAnexos } from "../config.js";

/** El almacén elegido por configuración y el tamaño máximo de un anexo; sin configuración, no hay almacén. */
export type AlmacenAnexos = { almacen: PuertoAlmacenAnexos; maxBytes: number };

export function crearAlmacenAnexos(config: ConfigAnexos | undefined): AlmacenAnexos | undefined {
  if (!config) return undefined;
  return { almacen: adaptadorAnexosFs(config.raiz), maxBytes: config.maxBytes };
}
