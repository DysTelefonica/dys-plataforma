import type { ZodType } from "zod";
import { TITULOS_ESTADO } from "../shared/estado";
import { ABIERTAS } from "../shared/nc-proyecto";

/** Lo que tiene toda búsqueda, además de sus filtros. */
export type ConsultaBase = { sort: string; dir: "asc" | "desc"; page: number; size: number };
export type ClaveDe<C> = Exclude<keyof C, keyof ConsultaBase> & string;
export type CambiosDe<C> = Partial<Record<keyof C, string | number | undefined>>;

type Valor = { valor: string | number; texto: string };
export type Filtro<O> = {
  etiqueta: string;
  /** Los valores de una lista; un filtro sin ellos es un texto. */
  valores?: (o: O) => Valor[];
  /** Lo que se lee en la lista cuando no filtra. */
  vacio?: string;
};

export const iguales = (xs: readonly string[]): Valor[] => xs.map((x) => ({ valor: x, texto: x }));
export const conNombre = (xs: { id: number; nombre: string }[]): Valor[] =>
  xs.map((x) => ({ valor: x.id, texto: x.nombre }));
export const conTitulo = (titulos: Record<string, string>): Valor[] =>
  Object.entries(titulos).map(([valor, texto]) => ({ valor, texto }));
export const SI_NO = {
  vacio: "Cualquiera",
  valores: (): Valor[] => conTitulo({ si: "Sí", no: "No" }),
};
export const ESTADO = {
  etiqueta: "Estado",
  vacio: "Todos",
  valores: (): Valor[] => [...iguales([ABIERTAS]), ...conTitulo(TITULOS_ESTADO)],
};

const TODOS = "todos";

/**
 * Una búsqueda que está en la dirección: una vacía es que aún no se ha elegido nada, y se empieza con los filtros
 * iniciales; con todos quitados lleva `estado=todos`, que no llega a la API.
 */
export function definirBusqueda<C extends ConsultaBase, O>({
  esquema,
  filtros,
  principales,
}: {
  esquema: ZodType<C>;
  filtros: Record<ClaveDe<C>, Filtro<O>>;
  /** Los que están siempre a la vista; los demás, tras «Más filtros». */
  principales: ClaveDe<C>[];
}) {
  const defecto: Partial<Record<string, unknown>> = esquema.parse({});

  /** Los parámetros para la API, sin los valores por defecto. */
  const aPeticion = (consulta: CambiosDe<C>): URLSearchParams => {
    const params = new URLSearchParams();
    for (const [clave, valor] of Object.entries(consulta)) {
      if (valor !== undefined && valor !== "" && valor !== defecto[clave]) {
        params.set(clave, String(valor));
      }
    }
    return params;
  };

  return {
    filtros,
    principales,
    claves: Object.keys(filtros) as ClaveDe<C>[],
    aPeticion,
    /** Los parámetros para la dirección. */
    aBusqueda: (consulta: CambiosDe<C>): URLSearchParams => {
      const params = aPeticion(consulta);
      if (params.size === 0) params.set("estado", TODOS);
      return params;
    },
    /** `consulta` falta si empieza con los filtros iniciales y todavía no se saben. */
    leer: (
      params: URLSearchParams,
      inicial: object | undefined,
    ): { consulta: C | undefined; invalida: boolean } => {
      const datos = Object.fromEntries(params);
      if (datos.estado === TODOS) delete datos.estado;
      const leida = esquema.safeParse(datos);
      if (leida.success && params.size > 0) return { consulta: leida.data, invalida: false };
      return { consulta: inicial && esquema.parse(inicial), invalida: !leida.success };
    },
    /** El texto de un valor; si no está entre las opciones, el valor. */
    textoDe: (clave: ClaveDe<C>, valor: string | number, opciones: O): string =>
      filtros[clave].valores?.(opciones).find((v) => v.valor === valor)?.texto ?? String(valor),
  };
}
export type Busqueda<C extends ConsultaBase, O> = ReturnType<typeof definirBusqueda<C, O>>;

/** `2026-12-16` → `16/12/2026`. */
export const fecha = (dia: string | null) => dia?.split("-").reverse().join("/") ?? "";

/** Los días que hace de ese día, `AAAA-MM-DD`; negativos si aún no ha llegado. */
export function diasDesde(dia: string): number {
  const hoy = new Date();
  return Math.round(
    (Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.parse(dia)) / 86_400_000,
  );
}
