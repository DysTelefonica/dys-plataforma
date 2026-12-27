import {
  type Auditorias,
  auditoriasSchema,
  type OpcionesNcAuditoria,
  opcionesNcAuditoriaSchema,
  type PaginaNcAuditoria,
  paginaNcAuditoriaSchema,
} from "../shared/auditorias";
import { type FichaNcAuditoria, fichaNcAuditoriaSchema } from "../shared/ficha-auditoria";
import {
  type FichaNc,
  fichaNcSchema,
  type Historial,
  historialSchema,
} from "../shared/ficha-proyecto";
import { type Me, meSchema } from "../shared/me";
import {
  type OpcionesNc,
  opcionesNcSchema,
  type PaginaNc,
  paginaNcSchema,
} from "../shared/nc-proyecto";
import {
  type Ambito,
  type Contador,
  contadorSchema,
  type InicialSeguimiento,
  inicialSeguimientoSchema,
  type PaginaRevision,
  type PaginaTareas,
  paginaRevisionSchema,
  paginaTareasSchema,
} from "../shared/seguimiento";

/** Una respuesta de error de la API. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  /** Lo que ha dicho el servidor. */
  readonly texto: string | undefined;
  constructor(estado: number, codigo?: string, texto?: string) {
    super(`Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
  }
}

/** La API cuelga de la base de la web: `/nc/`, que la puerta quita antes de llegar al servidor. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

async function responder(ruta: string, signal?: AbortSignal): Promise<Response> {
  const respuesta = await fetch(urlApi(ruta), { signal });
  if (!respuesta.ok) {
    // Un error de la puerta puede no ser JSON.
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(respuesta.status, cuerpo?.codigo, cuerpo?.error);
  }
  return respuesta;
}

const pedir = async <T>(
  ruta: string,
  esquema: { parse: (dato: unknown) => T },
  signal?: AbortSignal,
): Promise<T> => esquema.parse(await (await responder(ruta, signal)).json());

/** El fichero de un documento. `base`: `nc-proyecto` o `nc-auditoria`. */
export const fetchDocumento = async (base: string, id: number): Promise<Blob> =>
  (await responder(`/api/${base}/documentos/${id}`)).blob();

/** Un .xlsx, con el nombre que le da el servidor. */
async function fetchExcel(ruta: string) {
  const respuesta = await responder(ruta);
  const nombre = /filename="([^"]+)"/.exec(respuesta.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await respuesta.blob(), nombre: nombre ?? "no-conformidades.xlsx" };
}
export const fetchExcelNc = (peticion: URLSearchParams) =>
  fetchExcel(`/api/nc-proyecto/exportar.xlsx?${peticion}`);
export const fetchExcelTareas = (peticion: URLSearchParams) =>
  fetchExcel(`/api/seguimiento/proyecto/tareas/exportar.xlsx?${peticion}`);

export const fetchMe = (): Promise<Me> => pedir("/api/me", meSchema);

export const fetchNcProyecto = (peticion: URLSearchParams, signal?: AbortSignal) =>
  pedir<PaginaNc>(`/api/nc-proyecto?${peticion}`, paginaNcSchema, signal);

export const fetchOpcionesNc = (signal?: AbortSignal) =>
  pedir<OpcionesNc>("/api/nc-proyecto/opciones", opcionesNcSchema, signal);

export const fetchFichaNc = (id: string, signal?: AbortSignal) =>
  pedir<FichaNc>(`/api/nc-proyecto/${encodeURIComponent(id)}`, fichaNcSchema, signal);

/** `de`: `nc-proyecto` o `nc-auditoria`, y el identificador de una NC, `acciones/<id>` o `tareas/<id>`. */
export const fetchHistorial = (de: string, signal?: AbortSignal) =>
  pedir<Historial>(`/api/${de}/historial`, historialSchema, signal);

export const fetchAuditorias = (peticion: URLSearchParams, signal?: AbortSignal) =>
  pedir<Auditorias>(`/api/auditorias?${peticion}`, auditoriasSchema, signal);

export const fetchNcAuditoria = (peticion: URLSearchParams, signal?: AbortSignal) =>
  pedir<PaginaNcAuditoria>(`/api/nc-auditoria?${peticion}`, paginaNcAuditoriaSchema, signal);

export const fetchOpcionesNcAuditoria = (signal?: AbortSignal) =>
  pedir<OpcionesNcAuditoria>("/api/nc-auditoria/opciones", opcionesNcAuditoriaSchema, signal);

export const fetchFichaNcAuditoria = (id: string, signal?: AbortSignal) =>
  pedir<FichaNcAuditoria>(
    `/api/nc-auditoria/${encodeURIComponent(id)}`,
    fichaNcAuditoriaSchema,
    signal,
  );

export const fetchContador = (signal?: AbortSignal) =>
  pedir<Contador>("/api/seguimiento/contador", contadorSchema, signal);
export const fetchInicialSeguimiento = (ambito: Ambito, signal?: AbortSignal) =>
  pedir<InicialSeguimiento>(`/api/seguimiento/${ambito}/inicial`, inicialSeguimientoSchema, signal);

/** Las dos listas de Seguimiento. */
export const fetchSeguimiento = {
  tareas: (ambito: Ambito, peticion: URLSearchParams, signal?: AbortSignal) =>
    pedir<PaginaTareas>(
      `/api/seguimiento/${ambito}/tareas?${peticion}`,
      paginaTareasSchema,
      signal,
    ),
  revision: (ambito: Ambito, peticion: URLSearchParams, signal?: AbortSignal) =>
    pedir<PaginaRevision>(
      `/api/seguimiento/${ambito}/revision?${peticion}`,
      paginaRevisionSchema,
      signal,
    ),
};
