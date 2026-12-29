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
import { type FichaRegistro, fichaRegistroSchema } from "../shared/ficha";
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

/** An API error response. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  readonly texto: string | undefined;

  constructor(estado: number, codigo?: string, texto?: string) {
    super(texto ?? `Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
  }
}

/** The API hangs from the web base (`/seguridad/`), which the gateway strips before reaching the server. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

async function responder(ruta: string, opciones?: RequestInit): Promise<Response> {
  const respuesta = await fetch(urlApi(ruta), opciones);
  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(respuesta.status, cuerpo?.codigo, cuerpo?.error);
  }
  return respuesta;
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
