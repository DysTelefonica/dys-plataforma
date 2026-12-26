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

async function pedir<T>(
  ruta: string,
  esquema: { parse: (dato: unknown) => T },
  signal?: AbortSignal,
): Promise<T> {
  const respuesta = await fetch(urlApi(ruta), { signal });
  if (!respuesta.ok) {
    // Un error de la puerta puede no ser JSON.
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(respuesta.status, cuerpo?.codigo, cuerpo?.error);
  }
  return esquema.parse(await respuesta.json());
}

export const fetchMe = (): Promise<Me> => pedir("/api/me", meSchema);

export const fetchNcProyecto = (peticion: URLSearchParams, signal?: AbortSignal) =>
  pedir<PaginaNc>(`/api/nc-proyecto?${peticion}`, paginaNcSchema, signal);

export const fetchOpcionesNc = (signal?: AbortSignal) =>
  pedir<OpcionesNc>("/api/nc-proyecto/opciones", opcionesNcSchema, signal);

export const fetchFichaNc = (id: string, signal?: AbortSignal) =>
  pedir<FichaNc>(`/api/nc-proyecto/${encodeURIComponent(id)}`, fichaNcSchema, signal);

/** `de`: el identificador de una NC, o `acciones/<id>` o `tareas/<id>`. */
export const fetchHistorialNc = (de: string, signal?: AbortSignal) =>
  pedir<Historial>(`/api/nc-proyecto/${de}/historial`, historialSchema, signal);
