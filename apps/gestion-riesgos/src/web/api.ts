import { type ArbolRespuesta, arbolRespuestaSchema } from "../shared/arbol";
import {
  type EstadoGestion,
  type ListaGestiones,
  listaGestionesSchema,
  type UltimoProyecto,
  ultimoProyectoSchema,
} from "../shared/gestiones";
import { type Me, meSchema } from "../shared/me";

/** API error response. */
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

/** API paths are relative to the app base `/riesgos/`, stripped by the gateway. */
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

function consultaGestiones(q: string, estado: EstadoGestion): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (estado !== "todas") params.set("estado", estado);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const fetchGestiones = (
  q: string,
  estado: EstadoGestion,
  signal?: AbortSignal,
): Promise<ListaGestiones> =>
  pedir(`/api/gestiones${consultaGestiones(q, estado)}`, listaGestionesSchema, signal);

export const urlExportarGestiones = (q: string, estado: EstadoGestion): string =>
  urlApi(`/api/gestiones/excel${consultaGestiones(q, estado)}`);

export const fetchUltimoProyecto = (signal?: AbortSignal): Promise<UltimoProyecto> =>
  pedir("/api/ultimo-proyecto", ultimoProyectoSchema, signal);

export const fetchArbol = (
  idProyecto: number,
  edicion?: number,
  signal?: AbortSignal,
): Promise<ArbolRespuesta> => {
  const qs = edicion != null ? `?edicion=${edicion}` : "";
  return pedir(`/api/gestiones/${idProyecto}/arbol${qs}`, arbolRespuestaSchema, signal);
};

export const urlExportarArbol = (idProyecto: number, edicion?: number): string => {
  const qs = edicion != null ? `?edicion=${edicion}` : "";
  return urlApi(`/api/gestiones/${idProyecto}/excel${qs}`);
};
