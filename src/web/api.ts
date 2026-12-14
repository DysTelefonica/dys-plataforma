import { type Me, meSchema } from "../shared/auth";
import {
  type OpcionesBusqueda,
  opcionesBusquedaSchema,
  type ResultadoBusqueda,
  resultadoBusquedaSchema,
} from "../shared/busqueda";
import {
  type FiltrosDisponibles,
  filtrosDisponiblesSchema,
  type PaginaExpedientes,
  paginaExpedientesSchema,
} from "../shared/expedientes";
import { type Ficha, fichaSchema } from "../shared/ficha";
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

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function enviar(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  if (res.ok) return res;
  const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(res.status, cuerpo?.error ?? `Error ${res.status}`);
}

/** `null` si no hay sesión. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return meSchema.parse(await (await enviar("/api/me")).json());
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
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

export async function fetchAvisos(): Promise<Avisos> {
  return avisosSchema.parse(await (await enviar("/api/avisos")).json());
}

export async function marcarAvisoLeido(id: number): Promise<void> {
  await enviar(`/api/avisos/${id}/leido`, { method: "POST" });
}

export async function fetchTareas(): Promise<Tareas> {
  return tareasSchema.parse(await (await enviar("/api/tareas")).json());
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

export async function fetchBusqueda(criterios: URLSearchParams): Promise<ResultadoBusqueda> {
  return resultadoBusquedaSchema.parse(
    await (await enviar(`/api/busqueda?${criterios.toString()}`)).json(),
  );
}

export async function fetchOpcionesBusqueda(): Promise<OpcionesBusqueda> {
  return opcionesBusquedaSchema.parse(await (await enviar("/api/busqueda/opciones")).json());
}

/** El .xlsx de la bandeja con los mismos filtros, búsqueda y orden (sin paginación). */
export async function exportarExpedientes(
  filtros: URLSearchParams,
): Promise<{ blob: Blob; nombre: string }> {
  const res = await enviar(`/api/expedientes/exportar.xlsx?${filtros.toString()}`);
  const nombre = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  return { blob: await res.blob(), nombre: nombre ?? "expedientes.xlsx" };
}
