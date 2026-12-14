import { type Me, meSchema } from "../shared/auth";
import { type Resumen, resumenSchema } from "../shared/resumen";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Segundos indicados por Retry-After en un 429. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

async function enviar(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  if (res.ok) return res;
  const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null;
  const retry = Number(res.headers.get("Retry-After"));
  throw new ApiError(res.status, cuerpo?.error ?? `Error ${res.status}`, retry > 0 ? retry : null);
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
