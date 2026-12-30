import {
  type AnexoEliminadoResponse,
  type AnexoMutadoResponse,
  anexoEliminadoResponseSchema,
  anexoMutadoResponseSchema,
  type GuardarNotasCalidadBody,
  type PublicacionContextoResponse,
  type PublicacionMutadaResponse,
  type PublicarEdicionResponse,
  publicacionContextoResponseSchema,
  publicacionMutadaResponseSchema,
  publicarEdicionResponseSchema,
  type RechazarPublicacionBody,
  type RenombrarAnexoBody,
  type SincronizarSuministradoresResponse,
  sincronizarSuministradoresResponseSchema,
} from "../shared/anexos-publicacion";
import { type ArbolRespuesta, arbolRespuestaSchema } from "../shared/arbol";
import {
  type ActualizarBibliotecaBody,
  type AmbitoAnexo,
  type AnexosRespuesta,
  anexosRespuestaSchema,
  type BibliotecaEliminadoRespuesta,
  type BibliotecaItem,
  type BibliotecaRespuesta,
  type BibliotecaUsoRespuesta,
  bibliotecaEliminadoRespuestaSchema,
  bibliotecaItemSchema,
  bibliotecaRespuestaSchema,
  bibliotecaUsoRespuestaSchema,
  type CambiosRespuesta,
  type CrearBibliotecaBody,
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
import {
  type CancelarAceptacionBody,
  type EstadoRiesgoMutadoResponse,
  estadoRiesgoMutadoResponseSchema,
  type ProponerAceptacionBody,
  type ProponerRetiradaBody,
  type VisarEstadoBody,
} from "../shared/estados-riesgo";
import { type FichaRiesgoRespuesta, fichaRiesgoRespuestaSchema } from "../shared/ficha-riesgo";
import {
  type EstadoGestion,
  type ListaGestiones,
  listaGestionesSchema,
  type UltimoProyecto,
  ultimoProyectoSchema,
} from "../shared/gestiones";
import {
  type DecisionNcContextoResponse,
  type DecisionNcMutadaResponse,
  decisionNcContextoResponseSchema,
  decisionNcMutadaResponseSchema,
  type EditarMaterializacionBody,
  type GuardarDecisionNcBody,
  type MaterializacionMutadaResponse,
  type MaterializarRiesgoBody,
  materializacionMutadaResponseSchema,
} from "../shared/materializaciones";
import { type Me, meSchema } from "../shared/me";
import {
  type AccionEliminadaResponse,
  type AccionMutadaResponse,
  type AccionPlanBody,
  type ActualizarPlanBody,
  accionEliminadaResponseSchema,
  accionMutadaResponseSchema,
  type CrearPlanBody,
  type GuardarPriorizacionBody,
  type GuardarPriorizacionResponse,
  guardarPriorizacionResponseSchema,
  type PlanEliminadoResponse,
  type PlanMutadoResponse,
  type PriorizacionRespuesta,
  planEliminadoResponseSchema,
  planMutadoResponseSchema,
  priorizacionRespuestaSchema,
  type TipoPlanRuta,
} from "../shared/planes-escritura";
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
  type ActualizarRiesgoBody,
  type CrearRiesgoBody,
  type OpcionesRiesgoRespuesta,
  opcionesRiesgoRespuestaSchema,
  type RiesgoEliminadoResponse,
  type RiesgoMutadoResponse,
  riesgoEliminadoResponseSchema,
  riesgoMutadoResponseSchema,
} from "../shared/riesgos-escritura";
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
  readonly errores: readonly string[] | undefined;

  constructor(estado: number, codigo?: string, texto?: string, errores?: readonly string[]) {
    super(`Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
    this.errores = errores;
  }
}

/** API paths are relative to the app base `/riesgos/`, stripped by the gateway. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

async function responder(ruta: string, opciones?: RequestInit): Promise<Response> {
  const respuesta = await fetch(urlApi(ruta), opciones);
  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => undefined);
    const errores = Array.isArray(cuerpo?.errores)
      ? cuerpo.errores.filter((e: unknown): e is string => typeof e === "string")
      : undefined;
    throw new ErrorApi(respuesta.status, cuerpo?.codigo, cuerpo?.error, errores);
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
  metodo: "POST" | "PUT" | "PATCH" | "DELETE",
  esquema: { parse: (dato: unknown) => T },
  cuerpo?: unknown,
): Promise<T> {
  const opciones: RequestInit = { method: metodo };
  if (cuerpo !== undefined) {
    opciones.headers = { "content-type": "application/json" };
    opciones.body = JSON.stringify(cuerpo);
  }
  const respuesta = await responder(ruta, opciones);
  return esquema.parse(await respuesta.json());
}

async function enviarFormulario<T>(
  ruta: string,
  formulario: FormData,
  esquema: { parse: (dato: unknown) => T },
): Promise<T> {
  const respuesta = await responder(ruta, { method: "POST", body: formulario });
  return esquema.parse(await respuesta.json());
}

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

export const fetchOpcionesRiesgo = (
  idProyecto: number,
  signal?: AbortSignal,
): Promise<OpcionesRiesgoRespuesta> =>
  pedir(`/api/gestiones/${idProyecto}/riesgos/opciones`, opcionesRiesgoRespuestaSchema, signal);

export const crearRiesgo = (
  idProyecto: number,
  cuerpo: CrearRiesgoBody,
): Promise<RiesgoMutadoResponse> =>
  enviar(`/api/gestiones/${idProyecto}/riesgos`, "POST", riesgoMutadoResponseSchema, cuerpo);

export const actualizarRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: ActualizarRiesgoBody,
): Promise<RiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}`,
    "PUT",
    riesgoMutadoResponseSchema,
    cuerpo,
  );

export const eliminarRiesgo = (
  idProyecto: number,
  idRiesgo: number,
): Promise<RiesgoEliminadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}`,
    "DELETE",
    riesgoEliminadoResponseSchema,
  );

export const crearPlan = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: CrearPlanBody,
): Promise<PlanMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes`,
    "POST",
    planMutadoResponseSchema,
    cuerpo,
  );

export const actualizarPlan = (
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  cuerpo: ActualizarPlanBody,
): Promise<PlanMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes/${tipo}/${idPlan}`,
    "PUT",
    planMutadoResponseSchema,
    cuerpo,
  );

export const eliminarPlan = (
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
): Promise<PlanEliminadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes/${tipo}/${idPlan}`,
    "DELETE",
    planEliminadoResponseSchema,
  );

export const crearAccionPlan = (
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  cuerpo: AccionPlanBody,
): Promise<AccionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes/${tipo}/${idPlan}/acciones`,
    "POST",
    accionMutadaResponseSchema,
    cuerpo,
  );

export const actualizarAccionPlan = (
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  idAccion: number,
  cuerpo: AccionPlanBody,
): Promise<AccionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes/${tipo}/${idPlan}/acciones/${idAccion}`,
    "PUT",
    accionMutadaResponseSchema,
    cuerpo,
  );

export const eliminarAccionPlan = (
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  idAccion: number,
): Promise<AccionEliminadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/planes/${tipo}/${idPlan}/acciones/${idAccion}`,
    "DELETE",
    accionEliminadaResponseSchema,
  );

export const fetchPriorizacion = (
  idProyecto: number,
  edicion?: number,
  signal?: AbortSignal,
  edicionId?: number,
): Promise<PriorizacionRespuesta> => {
  const params = new URLSearchParams();
  if (edicionId != null) params.set("edicionId", String(edicionId));
  else if (edicion != null) params.set("edicion", String(edicion));
  const qs = params.toString();
  return pedir(
    `/api/gestiones/${idProyecto}/priorizacion${qs ? `?${qs}` : ""}`,
    priorizacionRespuestaSchema,
    signal,
  );
};

export const guardarPriorizacion = (
  idProyecto: number,
  cuerpo: GuardarPriorizacionBody,
): Promise<GuardarPriorizacionResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/priorizacion`,
    "PUT",
    guardarPriorizacionResponseSchema,
    cuerpo,
  );

// Phase 4 Slice 4A: Acceptance & Retirement (CAP-8)
export const proponerAceptacionRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: ProponerAceptacionBody,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/aceptacion`,
    "POST",
    estadoRiesgoMutadoResponseSchema,
    cuerpo,
  );

export const cancelarAceptacionRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: CancelarAceptacionBody,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/aceptacion`,
    "DELETE",
    estadoRiesgoMutadoResponseSchema,
    cuerpo,
  );

export const visarAceptacionRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: VisarEstadoBody,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/aceptacion/visar`,
    "POST",
    estadoRiesgoMutadoResponseSchema,
    cuerpo,
  );

export const proponerRetiradaRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: ProponerRetiradaBody,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/retirada`,
    "POST",
    estadoRiesgoMutadoResponseSchema,
    cuerpo,
  );

export const cancelarRetiradaRiesgo = (
  idProyecto: number,
  idRiesgo: number,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/retirada`,
    "DELETE",
    estadoRiesgoMutadoResponseSchema,
  );

export const visarRetiradaRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: VisarEstadoBody,
): Promise<EstadoRiesgoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/retirada/visar`,
    "POST",
    estadoRiesgoMutadoResponseSchema,
    cuerpo,
  );

// Phase 4 Slice 4A: Biblioteca de Riesgos CRUD (CAP-13)
export const fetchUsoBiblioteca = (
  idRiesgoTipo: number,
  signal?: AbortSignal,
): Promise<BibliotecaUsoRespuesta> =>
  pedir(`/api/biblioteca/${idRiesgoTipo}/uso`, bibliotecaUsoRespuestaSchema, signal);

export const crearItemBiblioteca = (cuerpo: CrearBibliotecaBody): Promise<BibliotecaItem> =>
  enviar("/api/biblioteca", "POST", bibliotecaItemSchema, cuerpo);

export const actualizarItemBiblioteca = (
  idRiesgoTipo: number,
  cuerpo: ActualizarBibliotecaBody,
): Promise<BibliotecaItem> =>
  enviar(`/api/biblioteca/${idRiesgoTipo}`, "PUT", bibliotecaItemSchema, cuerpo);

export const eliminarItemBiblioteca = (
  idRiesgoTipo: number,
): Promise<BibliotecaEliminadoRespuesta> =>
  enviar(`/api/biblioteca/${idRiesgoTipo}`, "DELETE", bibliotecaEliminadoRespuestaSchema);

// Phase 4 Slice 4B: Risk Materializations & Unified Calidad NC Decision Modal (CAP-9)
export const materializarRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  cuerpo: MaterializarRiesgoBody,
): Promise<MaterializacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/materializaciones`,
    "POST",
    materializacionMutadaResponseSchema,
    cuerpo,
  );

export const editarMaterializacionRiesgo = (
  idProyecto: number,
  idRiesgo: number,
  idMat: number,
  cuerpo: EditarMaterializacionBody,
): Promise<MaterializacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/materializaciones/${idMat}`,
    "PATCH",
    materializacionMutadaResponseSchema,
    cuerpo,
  );

export const quitarMaterializacionRiesgo = (
  idProyecto: number,
  idRiesgo: number,
): Promise<MaterializacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/materializaciones/quitar`,
    "POST",
    materializacionMutadaResponseSchema,
    {},
  );

export const fetchDecisionNcContexto = (
  idProyecto: number,
  idRiesgo: number,
  idMat?: number | null,
  signal?: AbortSignal,
): Promise<DecisionNcContextoResponse> => {
  const qs = idMat != null ? `?idMat=${idMat}` : "";
  return pedir(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/materializaciones/decision${qs}`,
    decisionNcContextoResponseSchema,
    signal,
  );
};

export const guardarDecisionNc = (
  idProyecto: number,
  idRiesgo: number,
  idMat: number,
  cuerpo: GuardarDecisionNcBody,
): Promise<DecisionNcMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/riesgos/${idRiesgo}/materializaciones/${idMat}/decision`,
    "PUT",
    decisionNcMutadaResponseSchema,
    cuerpo,
  );

// Phase 5 Slice 5A: Anexos, UTE & Suministradores Evidence (CAP-12) and Publication (CAP-14)
export const urlDescargarAnexo = (idProyecto: number, idAnexo: number): string =>
  urlApi(`/api/gestiones/${idProyecto}/anexos/${idAnexo}/descargar`);

export const subirAnexoGestion = (
  idProyecto: number,
  formulario: FormData,
): Promise<AnexoMutadoResponse> =>
  enviarFormulario(`/api/gestiones/${idProyecto}/anexos`, formulario, anexoMutadoResponseSchema);

export const renombrarAnexoGestion = (
  idProyecto: number,
  idAnexo: number,
  cuerpo: RenombrarAnexoBody,
): Promise<AnexoMutadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/anexos/${idAnexo}`,
    "PATCH",
    anexoMutadoResponseSchema,
    cuerpo,
  );

export const eliminarAnexoGestion = (
  idProyecto: number,
  idAnexo: number,
): Promise<AnexoEliminadoResponse> =>
  enviar(`/api/gestiones/${idProyecto}/anexos/${idAnexo}`, "DELETE", anexoEliminadoResponseSchema);

export const fetchPublicacionGestion = (
  idProyecto: number,
  edicionId?: number,
  signal?: AbortSignal,
): Promise<PublicacionContextoResponse> => {
  const qs = edicionId != null ? `?edicionId=${edicionId}` : "";
  return pedir(
    `/api/gestiones/${idProyecto}/publicacion${qs}`,
    publicacionContextoResponseSchema,
    signal,
  );
};

export const subirEvidenciaUte = (
  idProyecto: number,
  fichero: File,
  reemplazar = false,
): Promise<AnexoMutadoResponse> => {
  const form = new FormData();
  form.set("fichero", fichero);
  if (reemplazar) form.set("reemplazar", "true");
  return enviarFormulario(
    `/api/gestiones/${idProyecto}/publicacion/evidencia-ute`,
    form,
    anexoMutadoResponseSchema,
  );
};

export const sincronizarSuministradoresPublicacion = (
  idProyecto: number,
): Promise<SincronizarSuministradoresResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/suministradores/sincronizar`,
    "POST",
    sincronizarSuministradoresResponseSchema,
    {},
  );

export const subirEvidenciaSuministrador = (
  idProyecto: number,
  idRegistro: number,
  fichero: File,
): Promise<AnexoMutadoResponse> => {
  const form = new FormData();
  form.set("fichero", fichero);
  return enviarFormulario(
    `/api/gestiones/${idProyecto}/publicacion/suministradores/${idRegistro}/evidencia`,
    form,
    anexoMutadoResponseSchema,
  );
};

export const eliminarEvidenciaSuministrador = (
  idProyecto: number,
  idRegistro: number,
): Promise<AnexoEliminadoResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/suministradores/${idRegistro}/evidencia`,
    "DELETE",
    anexoEliminadoResponseSchema,
  );

export const proponerPublicacion = (idProyecto: number): Promise<PublicacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/proponer`,
    "POST",
    publicacionMutadaResponseSchema,
    {},
  );

export const quitarPropuestaPublicacion = (
  idProyecto: number,
): Promise<PublicacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/quitar-propuesta`,
    "POST",
    publicacionMutadaResponseSchema,
    {},
  );

export const publicarEdicion = (
  idProyecto: number,
  propuestaEsUltimaEdicion: boolean,
): Promise<PublicarEdicionResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/publicar`,
    "POST",
    publicarEdicionResponseSchema,
    { propuestaEsUltimaEdicion },
  );

export const rechazarPropuestaPublicacion = (
  idProyecto: number,
  cuerpo: RechazarPublicacionBody,
): Promise<PublicacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/rechazar`,
    "POST",
    publicacionMutadaResponseSchema,
    cuerpo,
  );

export const guardarNotasCalidadPublicacion = (
  idProyecto: number,
  cuerpo: GuardarNotasCalidadBody,
): Promise<PublicacionMutadaResponse> =>
  enviar(
    `/api/gestiones/${idProyecto}/publicacion/notas`,
    "PUT",
    publicacionMutadaResponseSchema,
    cuerpo,
  );
