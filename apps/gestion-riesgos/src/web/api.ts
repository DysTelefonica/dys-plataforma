import { type ArbolRespuesta, arbolRespuestaSchema } from "../shared/arbol";
import {
  type AmbitoAnexo,
  type AnexosRespuesta,
  anexosRespuestaSchema,
  type BibliotecaRespuesta,
  bibliotecaRespuestaSchema,
  type CambiosRespuesta,
  cambiosRespuestaSchema,
} from "../shared/biblioteca";
import {
  type ActualizarEdicionBody,
  type EdicionActualizadaResponse,
  type EdicionEliminadaResponse,
  type EdicionReabiertaResponse,
  edicionActualizadaResponseSchema,
  edicionEliminadaResponseSchema,
  edicionReabiertaResponseSchema,
  type UltimaPublicacionResponse,
  ultimaPublicacionResponseSchema,
} from "../shared/ediciones-escritura";
import { type FichaRiesgoRespuesta, fichaRiesgoRespuestaSchema } from "../shared/ficha-riesgo";
import {
  type FiltrosGestiones,
  type ListaGestiones,
  listaGestionesSchema,
  type OpcionesFiltro,
  opcionesFiltroSchema,
  type UltimoProyecto,
  ultimoProyectoSchema,
} from "../shared/gestiones";
import { type Me, meSchema } from "../shared/me";
import {
  type CambiosGlobalRespuesta,
  cambiosGlobalRespuestaSchema,
  type DatosProyectoRespuesta,
  datosProyectoRespuestaSchema,
} from "../shared/proyecto";
import {
  type ActualizarGestionBody,
  type ActualizarRiesgoOfertaBody,
  type BuscarExpedientesResponse,
  buscarExpedientesResponseSchema,
  type CrearGestionBody,
  type CrearRiesgoOfertaBody,
  type DatosExpediente,
  datosExpedienteSchema,
  type GestionEliminadaResponse,
  type GestionMutadaResponse,
  gestionEliminadaResponseSchema,
  gestionMutadaResponseSchema,
  type RiesgoOfertaEliminadoResponse,
  type RiesgoOfertaMutadoResponse,
  riesgoOfertaEliminadoResponseSchema,
  riesgoOfertaMutadoResponseSchema,
} from "../shared/proyectos-escritura";
import {
  type AlcanceTareas,
  type TareasRespuesta,
  type TareasResumen,
  tareasRespuestaSchema,
  tareasResumenSchema,
} from "../shared/tareas";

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

/** The person declined to write as someone else: nothing was sent. */
export class EscrituraCancelada extends Error {
  /** What had the focus when asked. */
  readonly origen: Element | null;

  constructor(origen: Element | null) {
    super("Escritura cancelada");
    this.origen = origen;
  }
}

type Confirmacion = () => Promise<boolean>;
let confirmarActuar: Confirmacion | null = null;

/** Set only under «Actuar como»: every write asks through it before being sent. */
export const registrarConfirmacion = (confirmacion: Confirmacion | null): void => {
  confirmarActuar = confirmacion;
};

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

async function enviar<T>(
  ruta: string,
  metodo: "POST" | "PATCH" | "DELETE",
  esquema: { parse: (dato: unknown) => T },
  cuerpo?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {};
  const opciones: RequestInit = { method: metodo, headers };
  if (cuerpo !== undefined) {
    headers["content-type"] = "application/json";
    opciones.body = JSON.stringify(cuerpo);
  }
  if (confirmarActuar) {
    const origen = document.activeElement;
    if (!(await confirmarActuar())) throw new EscrituraCancelada(origen);
    headers["x-confirmar-actuar"] = "1";
  }
  const respuesta = await responder(ruta, opciones);
  return esquema.parse(await respuesta.json());
}

export const fetchMe = (): Promise<Me> => pedir("/api/me", meSchema);

function consultaGestiones({ q, estado, responsable, calidad }: FiltrosGestiones): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (estado !== "todas") params.set("estado", estado);
  if (responsable) params.set("responsable", responsable);
  if (calidad) params.set("calidad", calidad);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const fetchGestiones = (
  filtros: FiltrosGestiones,
  signal?: AbortSignal,
): Promise<ListaGestiones> =>
  pedir(`/api/gestiones${consultaGestiones(filtros)}`, listaGestionesSchema, signal);

export const fetchOpcionesFiltro = (signal?: AbortSignal): Promise<OpcionesFiltro> =>
  pedir("/api/gestiones/opciones-filtro", opcionesFiltroSchema, signal);

export const urlExportarGestiones = (filtros: FiltrosGestiones): string =>
  urlApi(`/api/gestiones/excel${consultaGestiones(filtros)}`);

export async function registrarUltimoProyecto(idProyecto: number): Promise<void> {
  await responder("/api/ultimo-proyecto", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idProyecto }),
  });
}

export const fetchUltimoProyecto = (signal?: AbortSignal): Promise<UltimoProyecto> =>
  pedir("/api/ultimo-proyecto", ultimoProyectoSchema, signal);

export const fetchArbol = (
  idProyecto: number,
  edicion?: number,
  signal?: AbortSignal,
  edicionId?: number,
): Promise<ArbolRespuesta> => {
  const params = new URLSearchParams();
  if (edicionId != null) params.set("edicionId", String(edicionId));
  else if (edicion != null) params.set("edicion", String(edicion));
  const qs = params.toString();
  return pedir(
    `/api/gestiones/${idProyecto}/arbol${qs ? `?${qs}` : ""}`,
    arbolRespuestaSchema,
    signal,
  );
};

export const urlExportarArbol = (idProyecto: number, edicion?: number): string => {
  const qs = edicion != null ? `?edicion=${edicion}` : "";
  return urlApi(`/api/gestiones/${idProyecto}/excel${qs}`);
};

export const fetchFichaRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  signal?: AbortSignal,
): Promise<FichaRiesgoRespuesta> =>
  pedir(`/api/gestiones/${idProyecto}/riesgos/${idRiesgo}`, fichaRiesgoRespuestaSchema, signal);

export const fetchAnexosGestion = (
  idProyecto: number,
  filtros: { edicionId?: number; riesgoId?: number; ambito?: AmbitoAnexo } = {},
  signal?: AbortSignal,
): Promise<AnexosRespuesta> => {
  const params = new URLSearchParams();
  if (filtros.edicionId != null) params.set("edicionId", String(filtros.edicionId));
  if (filtros.riesgoId != null) params.set("riesgoId", String(filtros.riesgoId));
  if (filtros.ambito && filtros.ambito !== "todos") params.set("ambito", filtros.ambito);
  const qs = params.toString();
  return pedir(
    `/api/gestiones/${idProyecto}/anexos${qs ? `?${qs}` : ""}`,
    anexosRespuestaSchema,
    signal,
  );
};

export const fetchCambiosGestion = (
  idProyecto: number,
  signal?: AbortSignal,
): Promise<CambiosRespuesta> =>
  pedir(`/api/gestiones/${idProyecto}/cambios`, cambiosRespuestaSchema, signal);

export const fetchBiblioteca = (
  filtros: { q?: string; familia?: string; soloActivos?: boolean } = {},
  signal?: AbortSignal,
): Promise<BibliotecaRespuesta> => {
  const params = new URLSearchParams();
  if (filtros.q?.trim()) params.set("q", filtros.q.trim());
  if (filtros.familia) params.set("familia", filtros.familia);
  if (filtros.soloActivos === false) params.set("soloActivos", "false");
  const qs = params.toString();
  return pedir(`/api/biblioteca${qs ? `?${qs}` : ""}`, bibliotecaRespuestaSchema, signal);
};

export const fetchTareas = (
  alcance?: AlcanceTareas,
  signal?: AbortSignal,
): Promise<TareasRespuesta> => {
  const qs = alcance ? `?alcance=${alcance}` : "";
  return pedir(`/api/tareas${qs}`, tareasRespuestaSchema, signal);
};

export const fetchTareasResumen = (signal?: AbortSignal): Promise<TareasResumen> =>
  pedir("/api/tareas/resumen", tareasResumenSchema, signal);

export const fetchDatosProyecto = (
  idProyecto: number,
  signal?: AbortSignal,
): Promise<DatosProyectoRespuesta> =>
  pedir(`/api/gestiones/${idProyecto}/proyecto`, datosProyectoRespuestaSchema, signal);

export const fetchCambiosGlobal = (
  q = "",
  signal?: AbortSignal,
): Promise<CambiosGlobalRespuesta> => {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return pedir(`/api/cambios${qs}`, cambiosGlobalRespuestaSchema, signal);
};

export const buscarExpedientes = (
  q = "",
  signal?: AbortSignal,
): Promise<BuscarExpedientesResponse> => {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return pedir(`/api/expedientes/buscar${qs}`, buscarExpedientesResponseSchema, signal);
};

export const fetchDatosExpediente = (
  idExpediente: number,
  signal?: AbortSignal,
): Promise<DatosExpediente> =>
  pedir(`/api/expedientes/${idExpediente}/datos`, datosExpedienteSchema, signal);

export const crearGestion = (cuerpo: CrearGestionBody): Promise<GestionMutadaResponse> =>
  enviar("/api/gestiones", "POST", gestionMutadaResponseSchema, cuerpo);

export const actualizarGestion = (
  idProyecto: number,
  cuerpo: ActualizarGestionBody,
): Promise<GestionMutadaResponse> =>
  enviar(`/api/gestiones/${idProyecto}`, "PATCH", gestionMutadaResponseSchema, cuerpo);

export const eliminarGestion = (idProyecto: number): Promise<GestionEliminadaResponse> =>
  enviar(`/api/gestiones/${idProyecto}`, "DELETE", gestionEliminadaResponseSchema);

export const crearRiesgoOferta = (
  idProyecto: number,
  cuerpo: CrearRiesgoOfertaBody,
): Promise<RiesgoOfertaMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos-oferta`,
    "POST",
    riesgoOfertaMutadoResponseSchema,
    cuerpo,
  );

export const actualizarRiesgoOferta = (
  idProyecto: number,
  idRiesgoExt: number,
  cuerpo: ActualizarRiesgoOfertaBody,
): Promise<RiesgoOfertaMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos-oferta/${idRiesgoExt}`,
    "PATCH",
    riesgoOfertaMutadoResponseSchema,
    cuerpo,
  );

export const eliminarRiesgoOferta = (
  idProyecto: number,
  idRiesgoExt: number,
): Promise<RiesgoOfertaEliminadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos-oferta/${idRiesgoExt}`,
    "DELETE",
    riesgoOfertaEliminadoResponseSchema,
  );

export const actualizarEdicion = (
  idProyecto: number,
  idEdicion: number,
  cuerpo: ActualizarEdicionBody,
): Promise<EdicionActualizadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/ediciones/${idEdicion}`,
    "PATCH",
    edicionActualizadaResponseSchema,
    cuerpo,
  );

export const marcarUltimaPublicacion = (
  idProyecto: number,
  idEdicion: number,
  propuestaEsUltimaEdicion: boolean,
): Promise<UltimaPublicacionResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/ediciones/${idEdicion}/ultima-publicacion`,
    "PATCH",
    ultimaPublicacionResponseSchema,
    { propuestaEsUltimaEdicion },
  );

export const reabrirEdicion = (
  idProyecto: number,
  idEdicion: number,
): Promise<EdicionReabiertaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/ediciones/${idEdicion}/reabrir`,
    "POST",
    edicionReabiertaResponseSchema,
  );

export const eliminarEdicion = (
  idProyecto: number,
  idEdicion: number,
): Promise<EdicionEliminadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/ediciones/${idEdicion}`,
    "DELETE",
    edicionEliminadaResponseSchema,
  );
