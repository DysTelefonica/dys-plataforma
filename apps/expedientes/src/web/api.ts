import {
  type CuerpoAlta,
  type PropuestaAlta,
  propuestaAltaSchema,
  type RespuestaAlta,
  respuestaAltaSchema,
  type TipoAlta,
} from "../shared/alta";
import type { RespuestaAnexos } from "../shared/anexos";
import { type Me, meSchema } from "../shared/auth";
import {
  type Consulta,
  type HijosBusqueda,
  hijosBusquedaSchema,
  type OpcionesBusqueda,
  opcionesBusquedaSchema,
  type ResultadoBusqueda,
  resultadoBusquedaSchema,
  type UltimoCambioPie,
  ultimoCambioSchema,
} from "../shared/busqueda";
import {
  type OpcionesTecnicas,
  opcionesTecnicasSchema,
  type ResultadoTecnico,
  resultadoTecnicoSchema,
} from "../shared/busqueda-tecnica";
import {
  type CambiarTipo,
  type Padres,
  padresSchema,
  type ResultadoCambioTipo,
  resultadoCambioTipoSchema,
} from "../shared/cambiar-tipo";
import {
  type Catalogo,
  catalogoSchema,
  type Resultados,
  resultadosSchema,
} from "../shared/catalogo";
import {
  type EstadoE2e,
  estadoE2eSchema,
  type RespuestaE2e,
  respuestaE2eSchema,
} from "../shared/e2e";
import {
  type FamiliaE2e,
  familiaE2eSchema,
  type ListaEnlaces,
  listaEnlacesSchema,
  type ModoEnlaces,
  type PanelCola,
  panelColaSchema,
  type RespuestaDesvincularGestor,
  type RespuestaExportar,
  respuestaDesvincularGestorSchema,
  respuestaExportarSchema,
} from "../shared/e2e-gestor";
import { type RespuestaEliminar, respuestaEliminarSchema } from "../shared/eliminar";
import {
  type ClaveEntidad,
  type CuerpoEmpresa,
  type CuerpoRac,
  type ListaEntidad,
  listaEntidadSchema,
  type RespuestaEmpresa,
  type RespuestaEntidad,
  respuestaEmpresaSchema,
  respuestaEntidadSchema,
} from "../shared/entidades";
import {
  type AltaAnualidad,
  type AltaRespCalidadSeguridad,
  type AltaResponsable,
  type EditarResponsable,
  type OpcionesEntidadesFicha,
  opcionesEntidadesFichaSchema,
} from "../shared/entidades-ficha";
import {
  type FiltrosDisponibles,
  filtrosDisponiblesSchema,
  type PaginaExpedientes,
  paginaExpedientesSchema,
} from "../shared/expedientes";
import { type Ficha, fichaSchema, type Suministradores } from "../shared/ficha";
import type { CuerpoHito } from "../shared/hitos";
import { type InformeTarea, informeTareaSchema } from "../shared/informe-tarea";
import type { CuerpoModificado } from "../shared/modificados";
import { type MostrarEstado, mostrarEstadoSchema } from "../shared/mostrar-estado";
import {
  type CuerpoRegistrar,
  type DatosEdicion,
  datosEdicionSchema,
  type RespuestaRegistrar,
  respuestaRegistrarSchema,
} from "../shared/registrar";
import {
  arbolSuministradoresSchema,
  type CatalogoEmpresas,
  type ColocarEmpresa,
  catalogoEmpresasSchema,
  type MoverEmpresa,
} from "../shared/suministradores";
import {
  type Avisos,
  avisosSchema,
  type IniciarSuplantacion,
  type Persona,
  personasSchema,
  type ResumenSalida,
  respuestaSuplantacionSchema,
  resumenSalidaSchema,
} from "../shared/suplantacion";
import { type Proximos, proximosSchema, type Tareas, tareasSchema } from "../shared/tareas";
import {
  type AltaUsuarioTecnico,
  type RespuestaAltaTecnico,
  respuestaAltaTecnicoSchema,
  respuestaExistenteSchema,
  type UsuarioExistente,
} from "../shared/usuario-tecnico";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** El cuerpo JSON de la respuesta de error, por si lleva más que el mensaje. */
    readonly cuerpo: Record<string, unknown> | null = null,
    /** El 401 es del inicio de sesión provisional: se resuelve con el formulario de la web. */
    readonly inicioProvisional = false,
  ) {
    super(message);
  }
}

type Vigilante = (status: number, escritura: boolean) => void;
let alRechazar: Vigilante | undefined;

/** Avisa de cada respuesta de error; la usa la aplicación para notar que la sesión ha cambiado. Devuelve cómo dejarlo. */
export function vigilarRechazos(vigilante: Vigilante): () => void {
  alRechazar = vigilante;
  return () => {
    if (alRechazar === vigilante) alRechazar = undefined;
  };
}

/**
 * Dirección de una ruta de la API, colgada de la base con la que se compiló la web (`/` si no se
 * indica otra). La puerta quita ese prefijo antes de llegar al servidor.
 */
const urlApi = (ruta: string): string => `${import.meta.env.BASE_URL.replace(/\/$/, "")}${ruta}`;

async function enviar(ruta: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(urlApi(ruta), { credentials: "same-origin", ...init });
  if (res.ok) return res;
  const cuerpo = (await res.json().catch(() => null)) as
    | ({ error?: string } & Record<string, unknown>)
    | null;
  alRechazar?.(res.status, (init?.method ?? "GET") !== "GET");
  throw new ApiError(
    res.status,
    cuerpo?.error ?? `Error ${res.status}`,
    cuerpo,
    res.headers.get("x-inicio-de-sesion") === "provisional",
  );
}

/** `null` si no hay sesión y se puede iniciar aquí; con el pase de la Lanzadera, un 401 es un error. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return meSchema.parse(await (await enviar("/api/me")).json());
  } catch (error) {
    if (error instanceof ApiError && error.inicioProvisional) return null;
    throw error;
  }
}

export async function iniciarSesion(email: string, password: string): Promise<void> {
  await enviar("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export async function cerrarSesion(): Promise<void> {
  await enviar("/api/auth/logout", { method: "POST" });
}

function enviarJson(url: string, cuerpo: unknown): Promise<Response> {
  return enviar(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

export async function fetchPersonas(): Promise<Persona[]> {
  return personasSchema.parse(await (await enviar("/api/personas")).json()).personas;
}

export async function iniciarSuplantacion(entrada: IniciarSuplantacion): Promise<void> {
  respuestaSuplantacionSchema.parse(await (await enviarJson("/api/suplantacion", entrada)).json());
}

export async function actuarComo(motivo: string): Promise<void> {
  respuestaSuplantacionSchema.parse(
    await (await enviarJson("/api/suplantacion/actuar", { motivo })).json(),
  );
}

export async function salirSuplantacion(): Promise<ResumenSalida> {
  return resumenSalidaSchema.parse(
    await (await enviar("/api/suplantacion/salir", { method: "POST" })).json(),
  );
}

/** La página lo pide sola cada minuto: sin la cabecera, mantendría viva la sesión de la Lanzadera. */
export async function fetchAvisos(): Promise<Avisos> {
  const res = await enviar("/api/avisos", { headers: { "x-peticion-de-fondo": "1" } });
  return avisosSchema.parse(await res.json());
}

export async function marcarAvisoLeido(id: number): Promise<void> {
  await enviar(`/api/avisos/${id}/leido`, { method: "POST" });
}

export async function fetchTareas(): Promise<Tareas> {
  return tareasSchema.parse(await (await enviar("/api/tareas")).json());
}

export async function fetchInformeTarea(tipo: number): Promise<InformeTarea> {
  return informeTareaSchema.parse(await (await enviar(`/api/tareas/${tipo}/informe`)).json());
}

export async function fetchProximos(): Promise<Proximos> {
  return proximosSchema.parse(await (await enviar("/api/proximos")).json());
}

export async function fetchExpedientes(params: URLSearchParams): Promise<PaginaExpedientes> {
  return paginaExpedientesSchema.parse(
    await (await enviar(`/api/expedientes?${params.toString()}`)).json(),
  );
}

export async function fetchFiltros(): Promise<FiltrosDisponibles> {
  return filtrosDisponiblesSchema.parse(await (await enviar("/api/expedientes/filtros")).json());
}

export async function fetchFicha(id: string): Promise<Ficha> {
  return fichaSchema.parse(
    await (await enviar(`/api/expedientes/${encodeURIComponent(id)}`)).json(),
  );
}

/** Combos y datos del modo de edición de la cabecera (solo para quien puede editar). */
export async function fetchEdicion(id: number): Promise<DatosEdicion> {
  return datosEdicionSchema.parse(
    await (await enviar(`/api/expedientes/${encodeURIComponent(String(id))}/edicion`)).json(),
  );
}

/**
 * «Registrar» de la ficha: guarda General y Fechas. Los rechazos de las reglas del legacy llegan como
 * `ApiError` 409 con su mensaje. «Actuar como» exige su confirmación.
 */
export async function registrarCabecera(
  id: number,
  cuerpo: CuerpoRegistrar,
  actuando: boolean,
): Promise<RespuestaRegistrar> {
  const res = await enviarPut(
    `/api/expedientes/${encodeURIComponent(String(id))}`,
    cuerpo,
    actuando,
  );
  return respuestaRegistrarSchema.parse(await res.json());
}

export async function fetchBusqueda(criterios: URLSearchParams): Promise<ResultadoBusqueda> {
  return resultadoBusquedaSchema.parse(
    await (await enviar(`/api/busqueda?${criterios.toString()}`)).json(),
  );
}

/** Hijos directos de un AM o de un lote, sin filtrar por los criterios (como los muestra el legacy al pulsar). */
export async function fetchHijosBusqueda(id: number): Promise<HijosBusqueda> {
  return hijosBusquedaSchema.parse(await (await enviar(`/api/busqueda/hijos?id=${id}`)).json());
}

export async function fetchEntidad(clave: ClaveEntidad, q?: string): Promise<ListaEntidad> {
  const params = new URLSearchParams(q ? { q } : {});
  return listaEntidadSchema.parse(
    await (await enviar(`/api/entidades/${clave}?${params.toString()}`)).json(),
  );
}

const urlEntidad = (clave: ClaveEntidad, id?: number) =>
  `/api/entidades/${clave}${id === undefined ? "" : `/${encodeURIComponent(String(id))}`}`;

/** Alta en un catálogo. Rechazos con el mensaje del legacy: `ApiError` 400 o 409. «Actuar como» exige su confirmación. */
export async function crearEntidad(
  clave: ClaveEntidad,
  cuerpo: CuerpoRac,
  actuando: boolean,
): Promise<RespuestaEntidad> {
  const res = await enviar(urlEntidad(clave), {
    method: "POST",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
  return respuestaEntidadSchema.parse(await res.json());
}

/** Edición de una fila de un catálogo. Rechazos con el mensaje del legacy: `ApiError` 400, 404 o 409. */
export async function editarEntidad(
  clave: ClaveEntidad,
  id: number,
  cuerpo: CuerpoRac,
  actuando: boolean,
): Promise<RespuestaEntidad> {
  const res = await enviar(urlEntidad(clave, id), {
    method: "PUT",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
  return respuestaEntidadSchema.parse(await res.json());
}

/** Alta de una empresa. Rechazos con el mensaje del legacy: `ApiError` 400 o 409. «Actuar como» exige su confirmación. */
export async function crearEmpresa(
  cuerpo: CuerpoEmpresa,
  actuando: boolean,
): Promise<RespuestaEmpresa> {
  const res = await enviar(urlEntidad("empresas"), {
    method: "POST",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
  return respuestaEmpresaSchema.parse(await res.json());
}

/** Edición de una empresa. Rechazos con el mensaje del legacy: `ApiError` 400, 404 o 409. */
export async function editarEmpresa(
  id: number,
  cuerpo: CuerpoEmpresa,
  actuando: boolean,
): Promise<RespuestaEmpresa> {
  const res = await enviar(urlEntidad("empresas", id), {
    method: "PUT",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
  return respuestaEmpresaSchema.parse(await res.json());
}

/** Baja de una fila de un catálogo o de una empresa. Rechazos con el mensaje de la web o del legacy: `ApiError` 404, 409 o 503 (no se pudo comprobar el uso de la empresa). */
export async function eliminarEntidad(
  clave: ClaveEntidad,
  id: number,
  actuando: boolean,
): Promise<void> {
  await enviar(urlEntidad(clave, id), {
    method: "DELETE",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
}

export async function fetchOpcionesBusqueda(): Promise<OpcionesBusqueda> {
  return opcionesBusquedaSchema.parse(await (await enviar("/api/busqueda/opciones")).json());
}

export async function fetchUltimoCambio(): Promise<UltimoCambioPie> {
  return ultimoCambioSchema.parse(await (await enviar("/api/busqueda/ultimo-cambio")).json());
}

export async function fetchBusquedaTecnica(criterios: URLSearchParams): Promise<ResultadoTecnico> {
  return resultadoTecnicoSchema.parse(
    await (await enviar(`/api/expedientes/tecnica?${criterios.toString()}`)).json(),
  );
}

export async function fetchOpcionesTecnicas(): Promise<OpcionesTecnicas> {
  return opcionesTecnicasSchema.parse(
    await (await enviar("/api/expedientes/tecnica/opciones")).json(),
  );
}

/** El .xlsx de la Búsqueda Simplificada con los mismos criterios, por id y sin tope. */
export async function exportarBusquedaTecnica(
  criterios: URLSearchParams,
  consulta: Consulta,
): Promise<{ blob: Blob; nombre: string }> {
  const params = new URLSearchParams(criterios);
  params.set("consulta", consulta);
  return descargaXlsx(`/api/expedientes/tecnica/exportar.xlsx?${params.toString()}`);
}

/** El .xlsx de una lista de la búsqueda: exactamente esos expedientes, en el orden de la lista. */
export async function exportarListaBusqueda(
  ids: number[],
  consulta: Consulta,
): Promise<{ blob: Blob; nombre: string }> {
  const params = new URLSearchParams({ ids: ids.join(","), consulta });
  return descargaXlsx(`/api/busqueda/exportar?${params.toString()}`);
}

/** El Informe Unificado: el contenido de las tres listas y los criterios con que se buscó. */
export async function exportarInformeUnificado(
  criterios: URLSearchParams,
  listas: { am: number[]; lo: number[]; ba: number[] },
  consulta: Consulta,
): Promise<{ blob: Blob; nombre: string }> {
  const params = new URLSearchParams(criterios);
  params.set("consulta", consulta);
  for (const [clave, ids] of Object.entries(listas)) {
    if (ids.length > 0) params.set(clave, ids.join(","));
  }
  return descargaXlsx(`/api/busqueda/informe-unificado?${params.toString()}`);
}

async function descargaXlsx(url: string): Promise<{ blob: Blob; nombre: string }> {
  const res = await enviar(url);
  const nombre = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await res.blob(), nombre: nombre ?? "expedientes.xlsx" };
}

/** El .xlsx de la bandeja con los mismos filtros, búsqueda y orden (sin paginación). */
export async function exportarExpedientes(
  filtros: URLSearchParams,
): Promise<{ blob: Blob; nombre: string }> {
  const res = await enviar(`/api/expedientes/exportar.xlsx?${filtros.toString()}`);
  const nombre = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await res.blob(), nombre: nombre ?? "expedientes.xlsx" };
}

export async function fetchMostrarEstado(): Promise<MostrarEstado> {
  return mostrarEstadoSchema.parse(await (await enviar("/api/preferencias/mostrar-estado")).json());
}

export async function guardarMostrarEstado(
  mostrarEstado: boolean,
  actuando: boolean,
): Promise<MostrarEstado> {
  const res = await enviarPut("/api/preferencias/mostrar-estado", { mostrarEstado }, actuando);
  return mostrarEstadoSchema.parse(await res.json());
}

export async function fetchCatalogo(): Promise<Catalogo> {
  return catalogoSchema.parse(await (await enviar("/api/catalogo")).json());
}

function enviarPut(url: string, cuerpo: unknown, actuando: boolean): Promise<Response> {
  return enviar(url, {
    method: "PUT",
    // Actuando como otra persona, cada escritura lleva la confirmación que exige el servidor.
    headers: { "Content-Type": "application/json", ...(actuando && { "X-Confirmar-Actuar": "1" }) },
    body: JSON.stringify(cuerpo),
  });
}

export async function fetchResultadosCatalogo(): Promise<Resultados> {
  return resultadosSchema.parse(await (await enviar("/api/catalogo/resultados")).json());
}

export async function exportarResultadosCatalogo(): Promise<{ blob: Blob; nombre: string }> {
  const res = await enviar("/api/catalogo/resultados.xlsx");
  const nombre = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await res.blob(), nombre: nombre ?? "catalogo-funciones.xlsx" };
}

export async function fetchEmpresas(q: string, propias: boolean): Promise<CatalogoEmpresas> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (propias) params.set("propias", "1");
  return catalogoEmpresasSchema.parse(
    await (await enviar(`/api/suministradores?${params.toString()}`)).json(),
  );
}

/** Los datos de una empresa para «Ver detalle» de la ficha: los lee cualquier perfil. */
export async function fetchEmpresa(id: number): Promise<RespuestaEmpresa> {
  return respuestaEmpresaSchema.parse(
    await (await enviar(`/api/suministradores/${encodeURIComponent(String(id))}`)).json(),
  );
}

/** Escritura del árbol de empresas: devuelve el árbol actualizado. «Actuar como» exige su confirmación. */
async function escribirSuministradores(
  method: "POST" | "PATCH" | "DELETE",
  url: string,
  cuerpo: ColocarEmpresa | MoverEmpresa | null,
  actuando: boolean,
): Promise<Suministradores> {
  const res = await enviar(url, {
    method,
    headers: {
      ...(cuerpo && { "Content-Type": "application/json" }),
      ...(actuando && { "X-Confirmar-Actuar": "1" }),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return arbolSuministradoresSchema.parse(await res.json());
}

/** Alta de un hito (con «upsert» por fecha). Rechazos con el mensaje del legacy: `ApiError` 409. «Actuar como» exige su confirmación. */
export async function anadirHito(
  expediente: number,
  cuerpo: CuerpoHito,
  actuando: boolean,
): Promise<void> {
  await enviar(`/api/expedientes/${encodeURIComponent(String(expediente))}/hitos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(actuando && { "X-Confirmar-Actuar": "1" }) },
    body: JSON.stringify(cuerpo),
  });
}

/**
 * Baja de los hitos con ese valor exacto de `FechaHito` (`YYYY-MM-DD` o `YYYY-MM-DDTHH:MM:SS`).
 * «Actuar como» exige su confirmación.
 */
export async function eliminarHitos(
  expediente: number,
  instante: string,
  actuando: boolean,
): Promise<void> {
  await enviar(
    `/api/expedientes/${encodeURIComponent(String(expediente))}/hitos/${encodeURIComponent(instante)}`,
    { method: "DELETE", headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined },
  );
}

const urlAnexos = (expediente: number) =>
  `/api/expedientes/${encodeURIComponent(String(expediente))}/anexos`;

/** La lista de anexos del expediente y si el servidor tiene almacén configurado. */
export async function fetchAnexos(expediente: number): Promise<RespuestaAnexos> {
  return (await (await enviar(urlAnexos(expediente))).json()) as RespuestaAnexos;
}

const rutaAnexo = (expediente: number, documento: number) =>
  `${urlAnexos(expediente)}/${encodeURIComponent(String(documento))}`;

/** El enlace con el que el navegador abre (descarga) un anexo. */
export const urlAnexo = (expediente: number, documento: number): string =>
  urlApi(rutaAnexo(expediente, documento));

/**
 * Añade un documento: el fichero viaja como cuerpo `application/octet-stream` y su nombre en `?nombre=`.
 * Rechazos con su mensaje: `ApiError` 400 (nombre), 409 (repetido), 413 (tamaño). «Actuar como» exige su confirmación.
 */
export async function subirAnexo(
  expediente: number,
  fichero: File,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlAnexos(expediente)}?nombre=${encodeURIComponent(fichero.name)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      ...(actuando && { "X-Confirmar-Actuar": "1" }),
    },
    body: fichero,
  });
}

/** Elimina un anexo (fila y fichero). «Actuar como» exige su confirmación. */
export async function eliminarAnexo(
  expediente: number,
  documento: number,
  actuando: boolean,
): Promise<void> {
  await enviar(rutaAnexo(expediente, documento), {
    method: "DELETE",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
}

const urlModificados = (expediente: number) =>
  `/api/expedientes/${encodeURIComponent(String(expediente))}/modificados`;
const cabecerasEscritura = (actuando: boolean) => ({
  "Content-Type": "application/json",
  ...(actuando && { "X-Confirmar-Actuar": "1" }),
});

/** Alta de un modificado (si ya hay uno con ese número, lo edita). Rechazos con el mensaje del legacy: `ApiError` 409. */
export async function anadirModificado(
  expediente: number,
  cuerpo: CuerpoModificado,
  actuando: boolean,
): Promise<void> {
  await enviar(urlModificados(expediente), {
    method: "POST",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
}

/** Edición de un modificado guardado. Rechazos con el mensaje del legacy: `ApiError` 404 o 409. */
export async function editarModificado(
  expediente: number,
  id: number,
  cuerpo: CuerpoModificado,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlModificados(expediente)}/${encodeURIComponent(String(id))}`, {
    method: "PUT",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
}

/** Baja de un modificado. «Actuar como» exige su confirmación. */
export async function eliminarModificado(
  expediente: number,
  id: number,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlModificados(expediente)}/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
}

/** Elimina el expediente (borrado duro). Rechazos con el mensaje del legacy: `ApiError` 409. «Actuar como» exige su confirmación. */
export async function eliminarExpediente(
  id: number,
  actuando: boolean,
): Promise<RespuestaEliminar> {
  const res = await enviar(`/api/expedientes/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
  return respuestaEliminarSchema.parse(await res.json());
}

const urlSuministradores = (expediente: number) =>
  `/api/expedientes/${encodeURIComponent(String(expediente))}/suministradores`;

export const colocarEmpresa = (expediente: number, cuerpo: ColocarEmpresa, actuando: boolean) =>
  escribirSuministradores("POST", urlSuministradores(expediente), cuerpo, actuando);

export const moverEmpresa = (
  expediente: number,
  relacion: number,
  cuerpo: MoverEmpresa,
  actuando: boolean,
) =>
  escribirSuministradores(
    "PATCH",
    `${urlSuministradores(expediente)}/${relacion}`,
    cuerpo,
    actuando,
  );

export const quitarEmpresa = (expediente: number, relacion: number, actuando: boolean) =>
  escribirSuministradores(
    "DELETE",
    `${urlSuministradores(expediente)}/${relacion}`,
    null,
    actuando,
  );

/** Cambiar Tipo: devuelve el expediente y cómo ha quedado. «Actuar como» exige su confirmación. */
export async function cambiarTipo(
  expediente: number,
  cuerpo: CambiarTipo,
  actuando: boolean,
): Promise<ResultadoCambioTipo> {
  const res = await enviar(
    `/api/expedientes/${encodeURIComponent(String(expediente))}/cambiar-tipo`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(actuando && { "X-Confirmar-Actuar": "1" }),
      },
      body: JSON.stringify(cuerpo),
    },
  );
  return resultadoCambioTipoSchema.parse(await res.json());
}

/** El buscador de padre del cambio de tipo. */
export async function fetchPadres(q: string): Promise<Padres> {
  return padresSchema.parse(
    await (await enviar(`/api/cambiar-tipo/padres?${new URLSearchParams({ q })}`)).json(),
  );
}

const urlE2e = (expediente: number) =>
  `/api/expedientes/${encodeURIComponent(String(expediente))}/e2e`;

/** ¿Tiene el expediente un enlace vivo con E2E? (`EstaVinculado`). */
export async function fetchEstadoE2e(expediente: number): Promise<EstadoE2e> {
  return estadoE2eSchema.parse(await (await enviar(urlE2e(expediente))).json());
}

/** Enlaza o desvincula la familia del expediente según su estado. «Actuar como» exige su confirmación. */
export async function alternarE2e(expediente: number, actuando: boolean): Promise<RespuestaE2e> {
  const res = await enviar(urlE2e(expediente), {
    method: "POST",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
  return respuestaE2eSchema.parse(await res.json());
}

const urlExp = (expediente: number) => `/api/expedientes/${encodeURIComponent(String(expediente))}`;

/** Opciones de catálogo para la pestaña Entidades editable (solo tramitadoras). */
export async function fetchOpcionesEntidades(expediente: number): Promise<OpcionesEntidadesFicha> {
  return opcionesEntidadesFichaSchema.parse(
    await (await enviar(`${urlExp(expediente)}/entidades/opciones`)).json(),
  );
}

async function postEntidad(
  expediente: number,
  bloque: string,
  cuerpo: unknown,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlExp(expediente)}/${bloque}`, {
    method: "POST",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
}

async function deleteEntidad(
  expediente: number,
  bloque: string,
  clave: number,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlExp(expediente)}/${bloque}/${encodeURIComponent(String(clave))}`, {
    method: "DELETE",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });
}

export const anadirComercial = (expediente: number, idComercial: number, actuando: boolean) =>
  postEntidad(expediente, "comerciales", { idComercial }, actuando);
export const quitarComercial = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "comerciales", idRel, actuando);

export const anadirCpv = (expediente: number, idCpv: number, actuando: boolean) =>
  postEntidad(expediente, "cpvs", { idCpv }, actuando);
export const quitarCpv = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "cpvs", idRel, actuando);

export const anadirLugar = (expediente: number, idLugar: number, actuando: boolean) =>
  postEntidad(expediente, "lugares", { idLugar }, actuando);
export const quitarLugar = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "lugares", idRel, actuando);

export const anadirPecal = (expediente: number, idPecal: number, actuando: boolean) =>
  postEntidad(expediente, "pecal", { idPecal }, actuando);
export const quitarPecal = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "pecal", idRel, actuando);

export const anadirRac = (expediente: number, idRac: number, actuando: boolean) =>
  postEntidad(expediente, "racs", { idRac }, actuando);
export const quitarRac = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "racs", idRel, actuando);

export const anadirResponsable = (expediente: number, cuerpo: AltaResponsable, actuando: boolean) =>
  postEntidad(expediente, "responsables", cuerpo, actuando);

export async function editarResponsable(
  expediente: number,
  idRel: number,
  cuerpo: EditarResponsable,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlExp(expediente)}/responsables/${encodeURIComponent(String(idRel))}`, {
    method: "PATCH",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
}

export const quitarResponsable = (expediente: number, idRel: number, actuando: boolean) =>
  deleteEntidad(expediente, "responsables", idRel, actuando);

export type TipoRespCalidadSeguridad = "calidad" | "seguridad";

export type ConfirmacionCambioPrincipal = {
  requiereConfirmacion: true;
  error: string;
  nombrePrincipalActual: string;
};

/** Extrae el 409 de confirmación de cambio de responsable principal; `null` para cualquier otro error. */
export function confirmacionCambioPrincipal(error: unknown): ConfirmacionCambioPrincipal | null {
  if (!(error instanceof ApiError) || error.status !== 409 || !error.cuerpo) return null;
  if (error.cuerpo.requiereConfirmacion !== true) return null;
  return {
    requiereConfirmacion: true,
    error: error.message,
    nombrePrincipalActual:
      typeof error.cuerpo.nombrePrincipalActual === "string"
        ? error.cuerpo.nombrePrincipalActual
        : "",
  };
}

export async function anadirResponsableCalidadSeguridad(
  expediente: number,
  tipo: TipoRespCalidadSeguridad,
  cuerpo: AltaRespCalidadSeguridad,
  actuando: boolean,
): Promise<void> {
  await enviar(`${urlExp(expediente)}/entidades/${tipo}`, {
    method: "POST",
    headers: cabecerasEscritura(actuando),
    body: JSON.stringify(cuerpo),
  });
}

export async function promoverResponsablePrincipal(
  expediente: number,
  tipo: TipoRespCalidadSeguridad,
  registroId: number,
  confirmarCambioPrincipal: boolean,
  actuando: boolean,
): Promise<void> {
  await enviar(
    `${urlExp(expediente)}/entidades/${tipo}/${encodeURIComponent(String(registroId))}/principal`,
    {
      method: "PATCH",
      headers: cabecerasEscritura(actuando),
      body: JSON.stringify(confirmarCambioPrincipal ? { confirmarCambioPrincipal: true } : {}),
    },
  );
}

export async function quitarResponsableCalidadSeguridad(
  expediente: number,
  tipo: TipoRespCalidadSeguridad,
  registroId: number,
  actuando: boolean,
): Promise<void> {
  await enviar(
    `${urlExp(expediente)}/entidades/${tipo}/${encodeURIComponent(String(registroId))}`,
    {
      method: "DELETE",
      headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
    },
  );
}

/** `UsuarioRegistrado_BuscarPorCorreo`: el usuario que ya tiene ese correo, o `null`. */
export async function fetchUsuarioExistente(correo: string): Promise<UsuarioExistente | null> {
  const params = new URLSearchParams({ correo });
  return respuestaExistenteSchema.parse(
    await (await enviar(`/api/usuarios-tecnicos/existente?${params.toString()}`)).json(),
  ).existente;
}

/** Alta de un usuario técnico (`UsuarioRegistrado_Alta`). Rechazos con el mensaje del legacy: `ApiError` 400 o 409. */
export async function altaUsuarioTecnico(
  cuerpo: AltaUsuarioTecnico,
): Promise<RespuestaAltaTecnico> {
  const res = await enviar("/api/usuarios-tecnicos", {
    method: "POST",
    headers: cabecerasEscritura(false),
    body: JSON.stringify(cuerpo),
  });
  return respuestaAltaTecnicoSchema.parse(await res.json());
}

export const anadirAnualidad = (expediente: number, cuerpo: AltaAnualidad, actuando: boolean) =>
  postEntidad(expediente, "anualidades", cuerpo, actuando);

export const quitarAnualidad = (expediente: number, anio: number, actuando: boolean) =>
  deleteEntidad(expediente, "anualidades", anio, actuando);

/** La cabecera con que se abre el alta: vacía o, con `padre`, la del derivado (`FormExpedienteAltaTipo`). */
export async function fetchPropuestaAlta(
  tipo: TipoAlta,
  padre: number | null,
): Promise<PropuestaAlta> {
  const params = new URLSearchParams({ tipo, ...(padre !== null && { padre: String(padre) }) });
  return propuestaAltaSchema.parse(
    await (await enviar(`/api/expedientes/alta/propuesta?${params.toString()}`)).json(),
  );
}

/** Alta de un expediente. Rechazos con el mensaje del legacy: `ApiError` 409. «Actuar como» exige su confirmación. */
export async function crearExpediente(
  cuerpo: CuerpoAlta,
  actuando: boolean,
): Promise<RespuestaAlta> {
  const res = await enviar("/api/expedientes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(actuando && { "X-Confirmar-Actuar": "1" }),
    },
    body: JSON.stringify(cuerpo),
  });
  return respuestaAltaSchema.parse(await res.json());
}

/*
 * Gestor E2E (`/api/e2e/*` y `/api/expedientes/:id/e2e/{exportar,json,desvincular}`). Solo para
 * tramitadores; las escrituras no valen en «Ver como» y, «Actuando como», llevan su confirmación.
 */

export async function fetchEnlacesE2e(modo: ModoEnlaces, q?: string): Promise<ListaEnlaces> {
  const params = new URLSearchParams({ modo });
  if (q) params.set("q", q);
  return listaEnlacesSchema.parse(
    await (await enviar(`/api/e2e/enlaces?${params.toString()}`)).json(),
  );
}

export async function fetchFamiliaE2e(id: number): Promise<FamiliaE2e> {
  return familiaE2eSchema.parse(
    await (await enviar(`/api/e2e/enlaces/${encodeURIComponent(String(id))}/familia`)).json(),
  );
}

export async function fetchColaE2e(): Promise<PanelCola> {
  return panelColaSchema.parse(await (await enviar("/api/e2e/cola")).json());
}

const escribirE2e = (id: number, accion: "exportar" | "json" | "desvincular", actuando: boolean) =>
  enviar(`/api/expedientes/${encodeURIComponent(String(id))}/e2e/${accion}`, {
    method: "POST",
    headers: actuando ? { "X-Confirmar-Actuar": "1" } : undefined,
  });

/** «Exportar a E2E ahora»: encola la familia (fila Manual/Pendiente). Rechazos: `ApiError` 409. */
export async function exportarAhoraE2e(id: number, actuando: boolean): Promise<RespuestaExportar> {
  return respuestaExportarSchema.parse(await (await escribirE2e(id, "exportar", actuando)).json());
}

/** «Desvincular» del Gestor: da de baja a toda la familia. */
export async function desvincularGestorE2e(
  id: number,
  actuando: boolean,
): Promise<RespuestaDesvincularGestor> {
  return respuestaDesvincularGestorSchema.parse(
    await (await escribirE2e(id, "desvincular", actuando)).json(),
  );
}

/** «Generar JSON»: el adjunto del servidor (sin BOM) con su nombre; asigna los ordinales que faltan. */
export async function generarJsonE2e(
  id: number,
  actuando: boolean,
): Promise<{ blob: Blob; contentDisposition: string | null }> {
  const res = await escribirE2e(id, "json", actuando);
  return { blob: await res.blob(), contentDisposition: res.headers.get("Content-Disposition") };
}
