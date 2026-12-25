import type { z } from "zod";
import {
  coberturasSchema,
  detalleTareaSchema,
  errorSchema,
  listaTareasSchema,
  type TipoPantallazo,
  type TipoVinculo,
} from "../shared/tablero";
import { urlApi } from "./api";
import { ErrorApi, mensajeError } from "./errores";
import { meSchema } from "./me-schema";

type Opciones = {
  metodo?: "GET" | "POST" | "PUT";
  /** Cuerpo JSON. */
  json?: unknown;
  /** Cuerpo binario (un pantallazo) con su tipo. */
  imagen?: { archivo: Blob; tipo: TipoPantallazo };
  /** En una suplantación de «actuar», la persona ya ha confirmado esta escritura. */
  confirmarActuar?: boolean;
  signal?: AbortSignal;
};

/** Una llamada a la API: respuesta validada con su esquema, y todo fallo convertido en `ErrorApi`. */
async function pedir<S extends z.ZodType>(
  ruta: string,
  esquema: S,
  { metodo = "GET", json, imagen, confirmarActuar, signal }: Opciones = {},
): Promise<z.output<S>> {
  const escritura = metodo !== "GET";
  const cabeceras: Record<string, string> = {};
  let cuerpo: BodyInit | undefined;
  if (json !== undefined) {
    cabeceras["content-type"] = "application/json";
    cuerpo = JSON.stringify(json);
  } else if (imagen) {
    cabeceras["content-type"] = imagen.tipo;
    cuerpo = imagen.archivo;
  }
  if (escritura && confirmarActuar) cabeceras["x-confirmar-actuar"] = "1";
  let respuesta: Response;
  try {
    respuesta = await fetch(urlApi(ruta), {
      method: metodo,
      headers: cabeceras,
      body: cuerpo,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ErrorApi(0, mensajeError(0, undefined, escritura));
  }
  const datos: unknown = await respuesta.json().catch(() => undefined);
  if (!respuesta.ok) {
    const motivo = errorSchema.safeParse(datos);
    throw new ErrorApi(
      respuesta.status,
      mensajeError(respuesta.status, motivo.success ? motivo.data.error : undefined, escritura),
    );
  }
  const valido = esquema.safeParse(datos);
  if (!valido.success) {
    throw new ErrorApi(0, "La respuesta del servidor no tiene el formato esperado.");
  }
  return valido.data;
}

export const api = {
  me: (signal?: AbortSignal) => pedir("/api/me", meSchema, { signal }),
  tareas: (signal?: AbortSignal) => pedir("/api/tareas", listaTareasSchema, { signal }),
  detalle: (id: number, signal?: AbortSignal) =>
    pedir(`/api/tareas/${id}`, detalleTareaSchema, { signal }),
  vinculos: (q: { repositorio: string; numero: number; tipo: TipoVinculo }, signal?: AbortSignal) =>
    pedir(
      `/api/vinculos?repositorio=${encodeURIComponent(q.repositorio)}&numero=${q.numero}&tipo=${q.tipo}`,
      coberturasSchema,
      { signal },
    ),
};

/** Dirección de un pantallazo para `<img src>`: misma sesión, sin cabeceras propias (es una lectura). */
export const urlPantallazo = (tareaId: number, pantallazoId: number): string =>
  urlApi(`/api/tareas/${tareaId}/pantallazos/${pantallazoId}`);
