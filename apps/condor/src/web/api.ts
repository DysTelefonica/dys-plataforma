import { type Me, meSchema } from "../shared/me";
import {
  type ConsultaSolicitudes,
  construirQuerySolicitudes,
  type DetalleSolicitud,
  detalleSolicitudSchema,
  type RespuestaEstados,
  type RespuestaSolicitudes,
  respuestaEstadosSchema,
  respuestaSolicitudesSchema,
} from "../shared/solicitudes";

/** An API error response. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  readonly texto: string | undefined;

  constructor(estado: number, codigo?: string, texto?: string) {
    super(`Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
  }
}

/** The API hangs from the web base (`/condor/`), which the gateway strips before reaching the server. */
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

export const rutaSolicitudes = (filtros: Partial<ConsultaSolicitudes>): string =>
  `/api/solicitudes?${construirQuerySolicitudes(filtros).toString()}`;

export const fetchSolicitudes = (
  filtros: Partial<ConsultaSolicitudes>,
  signal?: AbortSignal,
): Promise<RespuestaSolicitudes> =>
  pedir(rutaSolicitudes(filtros), respuestaSolicitudesSchema, signal);

export const fetchSolicitud = (id: number, signal?: AbortSignal): Promise<DetalleSolicitud> =>
  pedir(`/api/solicitudes/${id}`, detalleSolicitudSchema, signal);

export const fetchEstados = (signal?: AbortSignal): Promise<RespuestaEstados> =>
  pedir("/api/estados", respuestaEstadosSchema, signal);

export const rutaExportarSolicitudes = (filtros: Partial<ConsultaSolicitudes>): string =>
  `/api/solicitudes/exportar.xlsx?${construirQuerySolicitudes(filtros, false).toString()}`;

/** Downloads an Excel export through `/api`; the file never leaves the authenticated API surface. */
export async function descargarExcel(ruta: string, nombre: string): Promise<void> {
  const respuesta = await responder(ruta);
  const tipo =
    respuesta.headers.get("content-type") ??
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const url = URL.createObjectURL(new Blob([await respuesta.arrayBuffer()], { type: tipo }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}
