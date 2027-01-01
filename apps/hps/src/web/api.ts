import { z } from "zod";
import { type Me, meSchema } from "../shared/me";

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

/** The API hangs from the web base (`/hps/`), which the gateway strips before reaching the server. */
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

/** One table result from a rail query preset (`src/server/consultas.ts`). */
export type ResultadoConsulta = {
  titulo: string;
  columnas: { id: string; etiqueta: string }[];
  filas: Record<string, unknown>[];
};

const esquemaResultado = z.object({
  titulo: z.string(),
  columnas: z.array(z.object({ id: z.string(), etiqueta: z.string() })),
  filas: z.array(z.record(z.string(), z.unknown())),
});

/** Runs one read-only rail query preset; `params` carries the rail form values. */
export const fetchConsulta = (
  preset: string,
  params: Record<string, string>,
): Promise<ResultadoConsulta> =>
  pedir(
    `/api/consultas/${encodeURIComponent(preset)}?${new URLSearchParams(params)}`,
    esquemaResultado,
  );

const esquemaOpcionesEstado = z.object({
  empresatramitadora: z.array(z.string()),
  motivo: z.array(z.string()),
  cadenacontratistas: z.array(z.string()),
});

/** Dropdown options of the state query (`src/server/opciones.ts`). */
export const fetchOpcionesEstado = () =>
  pedir("/api/consultas/estado/opciones", esquemaOpcionesEstado);

/** Returns the relative API route to export one rail query preset as `.xlsx`. */
export const rutaExportarConsulta = (preset: string, params: Record<string, string>): string => {
  const qs = new URLSearchParams(params).toString();
  const base = `/api/consultas/${encodeURIComponent(preset)}/exportar.xlsx`;
  return qs ? `${base}?${qs}` : base;
};

/** Downloads an `.xlsx` file from an API route, surfacing JSON error messages cleanly. */
export async function descargarExcel(ruta: string, nombrePorDefecto: string): Promise<void> {
  const respuesta = await responder(ruta);
  const blob = await respuesta.blob();
  const disposicion = respuesta.headers.get("content-disposition") ?? "";
  const matchNombre = /filename="([^"]+)"/i.exec(disposicion);
  const nombre = matchNombre?.[1] ?? nombrePorDefecto;

  const urlObjeto = URL.createObjectURL(blob);
  try {
    const enlace = document.createElement("a");
    enlace.href = urlObjeto;
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
  } finally {
    URL.revokeObjectURL(urlObjeto);
  }
}
