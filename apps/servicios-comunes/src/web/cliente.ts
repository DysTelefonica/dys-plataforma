import type { z } from "zod";
import {
  type AltaTarea,
  coberturasSchema,
  detalleTareaSchema,
  type EnvioFicha,
  errorSchema,
  listaTareasSchema,
  type PersonasTarea,
  pantallazoCreadoSchema,
  type RondaPantallazo,
  type TipoPantallazo,
  type TipoVinculo,
  type Vincular,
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

type Escritura = { confirmarActuar?: boolean };
const post = (ruta: string, json: unknown, o: Escritura = {}) =>
  pedir(ruta, detalleTareaSchema, { metodo: "POST", json, ...o });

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
  crear: (cuerpo: AltaTarea, o?: Escritura) => post("/api/tareas", cuerpo, o),
  planificar: (id: number, c: { fechaPrevista: string; motivo: string }, o?: Escritura) =>
    post(`/api/tareas/${id}/planificar`, c, o),
  descartar: (id: number, c: { motivo: string }, o?: Escritura) =>
    post(`/api/tareas/${id}/descartar`, c, o),
  fechas: (
    id: number,
    c: { fechaPrevista?: string | null; fechaRealizacion?: string | null; motivo: string },
    o: Escritura = {},
  ) => pedir(`/api/tareas/${id}/fechas`, detalleTareaSchema, { metodo: "PUT", json: c, ...o }),
  personas: (id: number, c: PersonasTarea, o: Escritura = {}) =>
    pedir(`/api/tareas/${id}/personas`, detalleTareaSchema, { metodo: "PUT", json: c, ...o }),
  vincular: (id: number, c: Vincular, o?: Escritura) => post(`/api/tareas/${id}/vinculos`, c, o),
  quitarVinculo: (id: number, vid: number, c: { motivo: string }, o?: Escritura) =>
    post(`/api/tareas/${id}/vinculos/${vid}/quitar`, c, o),
  mover: (id: number, c: { a: "prueba" }, o?: Escritura) => post(`/api/tareas/${id}/mover`, c, o),
  ficha: (id: number, c: EnvioFicha, o?: Escritura) => post(`/api/tareas/${id}/ficha`, c, o),
  comentar: (id: number, c: { texto: string }, o?: Escritura) =>
    post(`/api/tareas/${id}/comentarios`, c, o),
  /** `ronda`: adónde va según lo que ve la persona; si ya no es así, el servidor lo rechaza. */
  subirPantallazo: (
    id: number,
    ronda: RondaPantallazo,
    archivo: Blob,
    tipo: TipoPantallazo,
    o: Escritura = {},
  ) =>
    pedir(`/api/tareas/${id}/pantallazos?ronda=${ronda}`, pantallazoCreadoSchema, {
      metodo: "POST",
      imagen: { archivo, tipo },
      ...o,
    }),
};

/** Dirección de un pantallazo para `<img src>`: misma sesión, sin cabeceras propias (es una lectura). */
export const urlPantallazo = (tareaId: number, pantallazoId: number): string =>
  urlApi(`/api/tareas/${tareaId}/pantallazos/${pantallazoId}`);
