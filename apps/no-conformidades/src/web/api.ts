import {
  type AltaCreada,
  type AltaProyecto,
  altaCreadaSchema,
  type OpcionesAlta,
  opcionesAltaSchema,
  type PaginaExpedientes,
  paginaExpedientesSchema,
} from "../shared/alta-proyecto";
import {
  type Auditorias,
  auditoriasSchema,
  type OpcionesNcAuditoria,
  opcionesNcAuditoriaSchema,
  type PaginaNcAuditoria,
  paginaNcAuditoriaSchema,
} from "../shared/auditorias";
import { CABECERA_CONFIRMAR } from "../shared/confirmar";
import {
  type EdicionNc,
  edicionSchema,
  type NcGuardada,
  ncGuardadaSchema,
  type ValoresNc,
} from "../shared/edicion-proyecto";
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
import {
  type AltaVinculada,
  type InicioVinculada,
  inicioVinculadaSchema,
} from "../shared/vinculada-proyecto";

/** Una respuesta de error de la API. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  /** Lo que ha dicho el servidor. */
  readonly texto: string | undefined;
  /** Un mensaje por cada campo que falta o no vale, en un 400. */
  readonly campos: Record<string, string> | undefined;
  /** La respuesta entera: en el 409 de lo que ha cambiado otra persona lleva lo que hay ahora. */
  readonly cuerpo: Record<string, unknown>;
  constructor(
    estado: number,
    codigo?: string,
    texto?: string,
    campos?: Record<string, string>,
    cuerpo: Record<string, unknown> = {},
  ) {
    super(`Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
    this.texto = texto;
    this.campos = campos;
    this.cuerpo = cuerpo;
  }
}

/** La API cuelga de la base de la web: `/nc/`, que la puerta quita antes de llegar al servidor. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

async function responder(ruta: string, opciones?: RequestInit): Promise<Response> {
  const respuesta = await fetch(urlApi(ruta), opciones);
  if (!respuesta.ok) {
    // Un error de la puerta puede no ser JSON.
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(respuesta.status, cuerpo?.codigo, cuerpo?.error, cuerpo?.campos, cuerpo);
  }
  return respuesta;
}

export const pedir = async <T>(
  ruta: string,
  esquema: { parse: (dato: unknown) => T },
  signal?: AbortSignal,
): Promise<T> => esquema.parse(await (await responder(ruta, { signal })).json());

/**
 * Toda escritura. Actuando como otra persona va confirmada: si no, el servidor la rechaza (428). Si pide confirmar algo
 * más, se pregunta con `me.preguntar` y se repite. Un formulario va como tal, con sus ficheros; lo demás, como JSON; y sin
 * `cuerpo`, sin nada.
 */
export async function escribir<T>(
  me: Me & { preguntar?: (que: string) => Promise<boolean> },
  method: "POST" | "PUT" | "DELETE",
  ruta: string,
  cuerpo: unknown,
  esquema: { parse: (dato: unknown) => T },
  confirmado: unknown[] = [],
): Promise<T> {
  // Sin red antes de enviar se sabe que no se ha guardado; si falla después, no.
  if (navigator.onLine === false) {
    const texto = "No hay conexión. No se ha guardado ni enviado nada en este intento.";
    throw new ErrorApi(0, undefined, texto);
  }
  const formulario = cuerpo instanceof FormData;
  const headers = new Headers(
    formulario || cuerpo === undefined ? undefined : { "Content-Type": "application/json" },
  );
  if (me.suplantacion?.modo === "actuar") headers.set("X-Confirmar-Actuar", "1");
  if (confirmado.length > 0) headers.set(CABECERA_CONFIRMAR, confirmado.join(","));
  const body = formulario ? cuerpo : JSON.stringify(cuerpo);
  try {
    return esquema.parse(await (await responder(ruta, { method, headers, body })).json());
  } catch (error) {
    const falta = error instanceof ErrorApi && error.codigo === "sin-confirmar" && error;
    if (!falta || !me.preguntar) throw error;
    if (!(await me.preguntar(falta.texto ?? ""))) {
      throw new ErrorApi(409, undefined, "No se ha guardado ningún cambio.");
    }
    const todo = [...confirmado, falta.cuerpo.confirmar];
    return escribir(me, method, ruta, cuerpo, esquema, todo);
  }
}

/** El fichero de un documento. `base`: `nc-proyecto` o `nc-auditoria`. */
export const fetchDocumento = async (base: string, id: number): Promise<Blob> =>
  (await responder(`/api/${base}/documentos/${id}`)).blob();

/** Un fichero que se descarga, con el nombre que le da el servidor. */
export async function fetchFichero(ruta: string) {
  const respuesta = await responder(ruta);
  const nombre = /filename="([^"]+)"/.exec(respuesta.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await respuesta.blob(), nombre: nombre ?? "no-conformidades" };
}
export const fetchExcelNc = (peticion: URLSearchParams) =>
  fetchFichero(`/api/nc-proyecto/exportar.xlsx?${peticion}`);
export const fetchExcelTareas = (peticion: URLSearchParams) =>
  fetchFichero(`/api/seguimiento/proyecto/tareas/exportar.xlsx?${peticion}`);

/** El informe Word. `ruta`: lo que va entre `/api/` y `informe.docx`; con `peticion`, el de toda la lista. */
export const fetchInforme = (ruta: string, peticion?: URLSearchParams) =>
  fetchFichero(`/api/${ruta}/informe.docx${peticion ? `?${peticion}` : ""}`);

export const fetchMe = (): Promise<Me> => pedir("/api/me", meSchema);

export const fetchNcProyecto = (peticion: URLSearchParams, signal?: AbortSignal) =>
  pedir<PaginaNc>(`/api/nc-proyecto?${peticion}`, paginaNcSchema, signal);

export const fetchOpcionesNc = (signal?: AbortSignal) =>
  pedir<OpcionesNc>("/api/nc-proyecto/opciones", opcionesNcSchema, signal);

export const fetchOpcionesAlta = (signal?: AbortSignal) =>
  pedir<OpcionesAlta>("/api/nc-proyecto/alta/opciones", opcionesAltaSchema, signal);
/** Lo vacío no filtra. */
export const fetchExpedientes = (consulta: { q: string; calidad: string; page: number }) => {
  const peticion = Object.entries(consulta).flatMap(([c, v]) => (v ? [[c, String(v)]] : []));
  return pedir<PaginaExpedientes>(
    `/api/expedientes?${new URLSearchParams(peticion)}`,
    paginaExpedientesSchema,
  );
};
export const crearNcProyecto = (me: Me, alta: AltaProyecto) =>
  escribir<AltaCreada>(me, "POST", "/api/nc-proyecto", alta, altaCreadaSchema);

export const fetchEdicionNc = (id: number, signal?: AbortSignal) =>
  pedir<EdicionNc>(`/api/nc-proyecto/${id}/edicion`, edicionSchema, signal);
/** `valores` lleva lo del formulario: el servidor lo lee como en el alta. */
export const guardarNcProyecto = (
  me: Me,
  id: number,
  cambio: { base: ValoresNc; valores: Record<keyof ValoresNc, string | number | null> },
) => escribir<NcGuardada>(me, "PUT", `/api/nc-proyecto/${id}`, cambio, ncGuardadaSchema);

export const fetchInicioVinculada = (id: string, signal?: AbortSignal) =>
  pedir<InicioVinculada>(
    `/api/nc-proyecto/${encodeURIComponent(id)}/vinculada`,
    inicioVinculadaSchema,
    signal,
  );
/** Si la original está borrada, la pantalla ya lo ha dicho: va confirmado. */
export const crearVinculada = (me: Me, de: InicioVinculada["original"], alta: AltaVinculada) =>
  escribir<AltaCreada>(
    me,
    "POST",
    `/api/nc-proyecto/${de.id}/vinculada`,
    alta,
    altaCreadaSchema,
    de.borrada ? ["borrada"] : [],
  );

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
