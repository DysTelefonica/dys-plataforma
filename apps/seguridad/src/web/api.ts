import {
  type ConsultaRegistros,
  construirQueryRegistros,
  type RespuestaOpcionesTipo,
  type RespuestaRegistros,
  type RespuestaTipos,
  type ResumenRegistro,
  respuestaOpcionesTipoSchema,
  respuestaRegistrosSchema,
  respuestaTiposSchema,
  resumenRegistroSchema,
} from "../shared/buscador";
import {
  CABECERA_CONFIRMAR_ACTUAR,
  type CuerpoEdicionRegistro,
  type CuerpoEscrituraRegistro,
  type RecuentosBaja,
} from "../shared/escritura";
import {
  CABECERA_NOMBRE_ADJUNTO,
  type CuerpoCrearRelacion,
  PLAZO_PETICION_MS,
  SUBIDA_AGOTADA,
} from "../shared/fase3";
import {
  type AdjuntoFicha,
  adjuntoFichaSchema,
  type FichaRegistro,
  fichaRegistroSchema,
  type RelacionFicha,
  relacionFichaSchema,
} from "../shared/ficha";
import { type RespuestaInalcanzables, respuestaInalcanzablesSchema } from "../shared/inalcanzables";
import { type Me, meSchema } from "../shared/me";
import {
  type ConsultaRelaciones,
  construirQueryRelaciones,
  type DetalleRelaciones,
  detalleRelacionesSchema,
  type RespuestaRelaciones,
  respuestaRelacionesSchema,
} from "../shared/relaciones";

export type DetallesErrorApi = {
  adjuntos?: number;
  relaciones?: number;
};

/** An API error response. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  readonly texto: string | undefined;
  readonly erroresCampo: Record<string, string> | undefined;
  readonly detalles: DetallesErrorApi | undefined;

  constructor(
    estado: number,
    codigo?: string,
    texto?: string,
    erroresCampo?: Record<string, string>,
    detalles?: DetallesErrorApi,
  ) {
    super(texto ?? `Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
    this.erroresCampo = erroresCampo;
    this.detalles = detalles;
  }
}

/** The API hangs from the web base (`/seguridad/`), which the gateway strips before reaching the server. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

function extraerErroresCampo(valor: unknown): Record<string, string> | undefined {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return undefined;
  const resultado: Record<string, string> = {};
  for (const [clave, mensaje] of Object.entries(valor as Record<string, unknown>)) {
    if (typeof mensaje === "string" && mensaje.trim() !== "") {
      resultado[clave] = mensaje;
    }
  }
  return Object.keys(resultado).length > 0 ? resultado : undefined;
}

function extraerDetalles(cuerpo: unknown): DetallesErrorApi | undefined {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) return undefined;
  const obj = cuerpo as Record<string, unknown>;
  const detalles: DetallesErrorApi = {};
  if (typeof obj.adjuntos === "number") detalles.adjuntos = obj.adjuntos;
  if (typeof obj.relaciones === "number") detalles.relaciones = obj.relaciones;
  return detalles.adjuntos !== undefined || detalles.relaciones !== undefined
    ? detalles
    : undefined;
}

async function responder(ruta: string, opciones?: RequestInit): Promise<Response> {
  const respuesta = await fetch(urlApi(ruta), opciones);
  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(
      respuesta.status,
      typeof cuerpo?.codigo === "string" ? cuerpo.codigo : undefined,
      typeof cuerpo?.error === "string" ? cuerpo.error : undefined,
      extraerErroresCampo(cuerpo?.erroresCampo),
      extraerDetalles(cuerpo),
    );
  }
  return respuesta;
}

function cabecerasEscritura(conJson: boolean, confirmarActuar?: boolean): Record<string, string> {
  const cabeceras: Record<string, string> = {};
  if (conJson) cabeceras["content-type"] = "application/json";
  if (confirmarActuar) cabeceras[CABECERA_CONFIRMAR_ACTUAR] = "1";
  return cabeceras;
}

export const pedir = async <T>(
  ruta: string,
  esquema: { parse: (dato: unknown) => T },
  signal?: AbortSignal,
): Promise<T> => esquema.parse(await (await responder(ruta, { signal })).json());

export const fetchMe = (): Promise<Me> => pedir("/api/me", meSchema);

export const fetchTipos = (signal?: AbortSignal): Promise<RespuestaTipos> =>
  pedir("/api/tipos", respuestaTiposSchema, signal);

export const fetchOpcionesTipo = (
  idTipo: number,
  signal?: AbortSignal,
): Promise<RespuestaOpcionesTipo> =>
  pedir(`/api/tipos/${idTipo}/opciones`, respuestaOpcionesTipoSchema, signal);

export const fetchRegistros = (
  filtros: Partial<ConsultaRegistros>,
  signal?: AbortSignal,
): Promise<RespuestaRegistros> => {
  const query = construirQueryRegistros(filtros, true).toString();
  const ruta = query ? `/api/registros?${query}` : "/api/registros";
  return pedir(ruta, respuestaRegistrosSchema, signal);
};

export const fetchResumenRegistro = (
  idTipo: number,
  id: number,
  signal?: AbortSignal,
): Promise<ResumenRegistro> =>
  pedir(`/api/registros/${idTipo}/${id}/resumen`, resumenRegistroSchema, signal);

export const fetchFichaRegistro = (
  idTipo: number,
  id: number,
  signal?: AbortSignal,
): Promise<FichaRegistro> => pedir(`/api/registros/${idTipo}/${id}`, fichaRegistroSchema, signal);

export const crearRegistro = async (
  idTipo: number,
  cuerpo: CuerpoEscrituraRegistro,
  confirmarActuar?: boolean,
): Promise<FichaRegistro> =>
  fichaRegistroSchema.parse(
    await (
      await responder(`/api/registros/${idTipo}`, {
        method: "POST",
        headers: cabecerasEscritura(true, confirmarActuar),
        body: JSON.stringify(cuerpo),
      })
    ).json(),
  );

export const actualizarRegistro = async (
  idTipo: number,
  id: number,
  cuerpo: CuerpoEdicionRegistro,
  confirmarActuar?: boolean,
): Promise<FichaRegistro> =>
  fichaRegistroSchema.parse(
    await (
      await responder(`/api/registros/${idTipo}/${id}`, {
        method: "PUT",
        headers: cabecerasEscritura(true, confirmarActuar),
        body: JSON.stringify(cuerpo),
      })
    ).json(),
  );

export const eliminarRegistro = async (
  idTipo: number,
  id: number,
  { adjuntos, relaciones }: RecuentosBaja,
  confirmarActuar?: boolean,
): Promise<void> => {
  const ruta = `/api/registros/${idTipo}/${id}?adjuntos=${adjuntos}&relaciones=${relaciones}`;
  await responder(ruta, {
    method: "DELETE",
    headers: cabecerasEscritura(false, confirmarActuar),
  });
};

export const crearRelacion = async (
  idTipo: number,
  id: number,
  cuerpo: CuerpoCrearRelacion,
  confirmarActuar?: boolean,
): Promise<RelacionFicha> =>
  relacionFichaSchema.parse(
    await (
      await responder(`/api/registros/${idTipo}/${id}/relaciones`, {
        method: "POST",
        headers: cabecerasEscritura(true, confirmarActuar),
        body: JSON.stringify(cuerpo),
      })
    ).json(),
  );

export const eliminarRelacion = async (
  idTipo: number,
  id: number,
  idRelacion: number,
  confirmarActuar?: boolean,
): Promise<void> => {
  await responder(`/api/registros/${idTipo}/${id}/relaciones/${idRelacion}`, {
    method: "DELETE",
    headers: cabecerasEscritura(false, confirmarActuar),
  });
};

const SUBIDA_SIN_RESPUESTA =
  "No se ha recibido respuesta del servidor y no se sabe si el archivo se ha guardado. Recargue la ficha y, si no aparece, inténtelo de nuevo.";
const SUBIDA_TARDIA_SIN_RESPUESTA =
  "La subida ha tardado demasiado y el servidor no ha confirmado que el archivo se haya guardado. Recargue la ficha y, si no aparece, inténtelo de nuevo con una conexión más rápida o con un archivo más pequeño.";

/**
 * An upload that ends without a message of the server. When its time runs out the browser rarely sees the 408: the
 * connection is cut while it is still sending, or the gateway answers 502. Neither says whether the file was stored, nor
 * that it was for the time: that comes from how long it took.
 */
function explicarSubida(error: unknown, inicio: number): unknown {
  const estado = error instanceof ErrorApi ? error.estado : 0;
  if (error instanceof ErrorApi && (error.texto || (estado !== 408 && estado < 500))) return error;
  if (estado === 408) return new ErrorApi(estado, undefined, SUBIDA_AGOTADA);
  const tarde = performance.now() - inicio >= PLAZO_PETICION_MS;
  return new ErrorApi(
    estado,
    undefined,
    tarde ? SUBIDA_TARDIA_SIN_RESPUESTA : SUBIDA_SIN_RESPUESTA,
  );
}

export const subirAdjunto = async (
  idTipo: number,
  id: number,
  archivo: File,
  confirmarActuar?: boolean,
): Promise<AdjuntoFicha> => {
  const cabeceras: Record<string, string> = {
    "content-type": "application/octet-stream",
    [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(archivo.name),
  };
  if (confirmarActuar) cabeceras[CABECERA_CONFIRMAR_ACTUAR] = "1";
  const inicio = performance.now();
  try {
    return adjuntoFichaSchema.parse(
      await (
        await responder(`/api/registros/${idTipo}/${id}/adjuntos`, {
          method: "POST",
          headers: cabeceras,
          body: archivo,
        })
      ).json(),
    );
  } catch (error) {
    throw explicarSubida(error, inicio);
  }
};

export const eliminarAdjunto = async (
  idTipo: number,
  id: number,
  idAdjunto: number,
  confirmarActuar?: boolean,
): Promise<void> => {
  await responder(`/api/registros/${idTipo}/${id}/adjuntos/${idAdjunto}`, {
    method: "DELETE",
    headers: cabecerasEscritura(false, confirmarActuar),
  });
};

export const urlDescargaAdjunto = (idTipo: number, id: number, idAdjunto: number): string =>
  urlApi(`/api/registros/${idTipo}/${id}/adjuntos/${idAdjunto}`);

export const urlDescargaAyuda = (formulario: string, archivo: string): string =>
  urlApi(`/api/ayuda-documental/${encodeURIComponent(formulario)}/${encodeURIComponent(archivo)}`);

export function rutaExportarRegistros(filtros: Partial<ConsultaRegistros>): string {
  const query = construirQueryRegistros(filtros, false).toString();
  return query ? `/api/registros/exportar.xlsx?${query}` : "/api/registros/exportar.xlsx";
}

export const RUTA_EXPORTAR_TIPOS = "/api/tipos/exportar.xlsx";

export const fetchRelaciones = (
  filtros: Partial<ConsultaRelaciones>,
  signal?: AbortSignal,
): Promise<RespuestaRelaciones> => {
  const query = construirQueryRelaciones(filtros, true).toString();
  const ruta = query ? `/api/relaciones?${query}` : "/api/relaciones";
  return pedir(ruta, respuestaRelacionesSchema, signal);
};

export const fetchDetalleRelaciones = (
  idTipo: number,
  id: number,
  signal?: AbortSignal,
): Promise<DetalleRelaciones> =>
  pedir(`/api/relaciones/${idTipo}/${id}`, detalleRelacionesSchema, signal);

export function rutaExportarRelaciones(filtros: Partial<ConsultaRelaciones>): string {
  const query = construirQueryRelaciones(filtros, false).toString();
  return query ? `/api/relaciones/exportar.xlsx?${query}` : "/api/relaciones/exportar.xlsx";
}

export const rutaExportarRelacionesDetalle = (idTipo: number, id: number): string =>
  `/api/relaciones/${idTipo}/${id}/exportar.xlsx`;

export const comprobarAnexosInalcanzables = async (): Promise<RespuestaInalcanzables> =>
  respuestaInalcanzablesSchema.parse(
    await (await responder("/api/anexos-inalcanzables/comprobar", { method: "POST" })).json(),
  );

export const RUTA_EXPORTAR_INALCANZABLES = "/api/anexos-inalcanzables/exportar.xlsx";

/** Downloads an `.xlsx` file from an API route, surfacing JSON error messages cleanly. */
export async function descargarExcel(ruta: string, nombrePorDefecto: string): Promise<void> {
  const respuesta = await responder(ruta);
  const blob = await respuesta.blob();
  const disposicion = respuesta.headers.get("content-disposition") ?? "";
  const matchNombre = /filename="([^"]+)"/i.exec(disposicion);
  const nombre = matchNombre?.[1] ?? nombrePorDefecto;

  const urlObjeto = URL.createObjectURL(blob);
  try {
    const enlace = document.createElement("a");
    enlace.href = urlObjeto;
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
  } finally {
    URL.revokeObjectURL(urlObjeto);
  }
}
