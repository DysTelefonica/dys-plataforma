import { type Me, meSchema } from "../shared/auth";
import {
  type AltaPersona,
  type EnlaceAcceso,
  enlaceAccesoSchema,
  type PersonaRegistrada,
  personaRegistradaSchema,
} from "../shared/personas";
import { type Resumen, resumenSchema } from "../shared/resumen";
import {
  type Avisos,
  avisosSchema,
  type Historial,
  historialSchema,
  type IniciarSuplantacion,
  type Persona,
  personasSchema,
  type ResumenSalida,
  respuestaSuplantacionSchema,
  resumenSalidaSchema,
} from "../shared/suplantacion";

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

export async function fetchResumen(): Promise<Resumen> {
  return resumenSchema.parse(await (await enviar("/api/resumen")).json());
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

export async function fetchHistorial(): Promise<Historial> {
  return historialSchema.parse(await (await enviar("/api/suplantaciones")).json());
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

export async function registrarPersona(entrada: AltaPersona): Promise<PersonaRegistrada> {
  return personaRegistradaSchema.parse(
    await (await enviarJson("/api/admin/personas", entrada)).json(),
  );
}

export async function crearEnlaceAcceso(personaId: number): Promise<EnlaceAcceso> {
  return enlaceAccesoSchema.parse(
    await (await enviar(`/api/admin/personas/${personaId}/enlace`, { method: "POST" })).json(),
  );
}

/** Quien usa el enlace no tiene sesión: el servidor responde 204 o el motivo del rechazo. */
export async function usarEnlaceAcceso(token: string, password: string): Promise<void> {
  await enviarJson("/api/acceso", { token, password });
}
