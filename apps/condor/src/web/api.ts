import { datosSolicitudSchema } from "../shared/datos-solicitud";
import { fichaExpedienteSchema } from "../shared/expedientes";
import { historialSolicitudSchema } from "../shared/historial";
import { type Me, meSchema } from "../shared/me";
import {
  fichaPeticionSchema,
  opcionesPeticionesSchema,
  respuestaPeticionesSchema,
} from "../shared/peticiones";
import { requisitosSolicitudSchema } from "../shared/requisitos";
import { resumenSolicitudSchema } from "../shared/solicitud";
import { opcionesFiltrosSchema, respuestaSolicitudesSchema } from "../shared/solicitudes";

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

export const fetchSolicitudes = (ruta: string, signal?: AbortSignal) =>
  pedir(ruta, respuestaSolicitudesSchema, signal);

export const fetchOpcionesSolicitudes = (signal?: AbortSignal) =>
  pedir("/api/solicitudes/opciones", opcionesFiltrosSchema, signal);

export const fetchPeticiones = (ruta: string, signal?: AbortSignal) =>
  pedir(ruta, respuestaPeticionesSchema, signal);

export const fetchOpcionesPeticiones = (signal?: AbortSignal) =>
  pedir("/api/peticiones/opciones", opcionesPeticionesSchema, signal);

export const fetchPeticion = (id: string, signal?: AbortSignal) =>
  pedir(`/api/peticiones/${encodeURIComponent(id)}`, fichaPeticionSchema, signal);

export const fetchExpediente = (id: string, signal?: AbortSignal) =>
  pedir(`/api/expedientes/${encodeURIComponent(id)}`, fichaExpedienteSchema, signal);

const rutaSolicitud = (id: string) => `/api/solicitudes/${encodeURIComponent(id)}`;

export const fetchResumen = (id: string, signal?: AbortSignal) =>
  pedir(rutaSolicitud(id), resumenSolicitudSchema, signal);

export const fetchRequisitos = async (id: string, signal?: AbortSignal) =>
  (await pedir(`${rutaSolicitud(id)}/requisitos`, requisitosSolicitudSchema, signal)).requisitos;

export const fetchDatos = (id: string, signal?: AbortSignal) =>
  pedir(`${rutaSolicitud(id)}/datos`, datosSolicitudSchema, signal);

export const fetchHistorial = (id: string, signal?: AbortSignal) =>
  pedir(`${rutaSolicitud(id)}/historial`, historialSolicitudSchema, signal);
