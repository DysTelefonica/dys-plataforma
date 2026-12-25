import { type Me, meSchema } from "../shared/me";

/** Una respuesta de error de la API. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string | undefined;
  constructor(estado: number, codigo?: string) {
    super(`Error ${estado}`);
    this.estado = estado;
    this.codigo = codigo;
  }
}

/** La API cuelga de la base de la web: `/nc/`, que la puerta quita antes de llegar al servidor. */
export const urlApi = (ruta: string, base: string = import.meta.env.BASE_URL): string =>
  `${base.replace(/\/$/, "")}${ruta}`;

export async function fetchMe(): Promise<Me> {
  const respuesta = await fetch(urlApi("/api/me"));
  if (!respuesta.ok) {
    // Un error de la puerta puede no ser JSON.
    const cuerpo = await respuesta.json().catch(() => undefined);
    throw new ErrorApi(respuesta.status, cuerpo?.codigo);
  }
  return meSchema.parse(await respuesta.json());
}
