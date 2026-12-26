import { TITULOS_ESTADO } from "../shared/estado";
import {
  ABIERTAS,
  type ColumnaNc,
  type ConsultaNc,
  consultaNcSchema,
  type OpcionesNc,
} from "../shared/nc-proyecto";

export type ClaveFiltro = Exclude<keyof ConsultaNc, "sort" | "dir" | "page" | "size">;
type Valor = { valor: string | number; texto: string };
type Filtro = {
  etiqueta: string;
  /** Los valores de una lista; un filtro sin ellos es un texto. */
  valores?: (o: OpcionesNc) => Valor[];
  /** Lo que se lee en la lista cuando no filtra. */
  vacio?: string;
};

const iguales = (xs: string[]): Valor[] => xs.map((x) => ({ valor: x, texto: x }));
const conNombre = (xs: { id: number; nombre: string }[]): Valor[] =>
  xs.map((x) => ({ valor: x.id, texto: x.nombre }));
const SI_NO = {
  vacio: "Cualquiera",
  valores: (): Valor[] => [
    { valor: "si", texto: "Sí" },
    { valor: "no", texto: "No" },
  ],
};

export const FILTROS: Record<ClaveFiltro, Filtro> = {
  q: { etiqueta: "Descripción, causa, acciones o tareas" },
  estado: {
    etiqueta: "Estado",
    vacio: "Todos",
    valores: () => [
      ...iguales([ABIERTAS]),
      ...Object.entries(TITULOS_ESTADO).map(([valor, texto]) => ({ valor, texto })),
    ],
  },
  expediente: {
    etiqueta: "Expediente",
    vacio: "Todos",
    valores: (o) =>
      o.expedientes.map((e) => ({
        valor: e.id,
        texto: [e.nombre, e.titulo].filter(Boolean).join(" · "),
      })),
  },
  calidad: {
    etiqueta: "Responsable de Calidad",
    vacio: "Todos",
    valores: (o) => conNombre(o.calidad),
  },
  codigo: { etiqueta: "Código", vacio: "Todos", valores: (o) => iguales(o.codigos) },
  descripcion: { etiqueta: "Descripción" },
  jefe: { etiqueta: "Jefe de proyecto", vacio: "Todos", valores: (o) => conNombre(o.jefes) },
  tipo: { etiqueta: "Tipo", vacio: "Todos", valores: (o) => conNombre(o.tipos) },
  juridica: { etiqueta: "Jurídica", vacio: "Todas", valores: (o) => iguales(o.juridicas) },
  requiereControl: { etiqueta: "Con control de eficacia", ...SI_NO },
  controlDescrito: { etiqueta: "Control de eficacia relleno", ...SI_NO },
  cerrada: { etiqueta: "Reg. cerrados", ...SI_NO },
  notas: { etiqueta: "Texto de las notas" },
};
export const CLAVES = Object.keys(FILTROS) as ClaveFiltro[];
/** Los que están siempre a la vista; los demás, tras «Más filtros». */
export const PRINCIPALES: ClaveFiltro[] = ["q", "estado", "expediente", "calidad"];

export const COLUMNAS: Record<ColumnaNc, string> = {
  codigo: "Código",
  descripcion: "Descripción",
  expediente: "Expediente",
  estado: "Estado",
  apertura: "Apertura",
  cierre: "Cierre",
};

/** El texto de un valor; si no está entre las opciones, el valor. */
export const textoDe = (clave: ClaveFiltro, valor: string | number, opciones: OpcionesNc): string =>
  FILTROS[clave].valores?.(opciones).find((v) => v.valor === valor)?.texto ?? String(valor);

/** Las opciones, con quien entra entre los jefes de proyecto si empieza filtrando por las suyas y no lo es de ninguna. */
export function conmigo(opciones: OpcionesNc, nombre: string): OpcionesNc {
  const { jefes, inicial } = opciones;
  const { jefe } = inicial;
  if (jefe === undefined || jefes.some((j) => j.id === jefe)) return opciones;
  return { ...opciones, jefes: [{ id: jefe, nombre }, ...jefes] };
}

/*
 * La búsqueda está en la dirección: una vacía es que aún no se ha elegido nada, y se empieza con los filtros iniciales;
 * con todos quitados lleva `estado=todos`, que no llega a la API.
 */
const TODOS = "todos";
const DEFECTO: Partial<Record<string, unknown>> = consultaNcSchema.parse({});

export type Cambios = Partial<Record<keyof ConsultaNc, string | number | undefined>>;

/** `consulta` falta si empieza con los filtros iniciales y todavía no se saben. */
export function leerBusqueda(
  params: URLSearchParams,
  inicial: OpcionesNc["inicial"] | undefined,
): { consulta: ConsultaNc | undefined; invalida: boolean } {
  const datos = Object.fromEntries(params);
  if (datos.estado === TODOS) delete datos.estado;
  const leida = consultaNcSchema.safeParse(datos);
  if (leida.success && params.size > 0) return { consulta: leida.data, invalida: false };
  return { consulta: inicial && consultaNcSchema.parse(inicial), invalida: !leida.success };
}

/** Los parámetros para la API, sin los valores por defecto. */
export function aPeticion(consulta: Cambios): URLSearchParams {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(consulta)) {
    if (valor !== undefined && valor !== "" && valor !== DEFECTO[clave]) {
      params.set(clave, String(valor));
    }
  }
  return params;
}

/** Los parámetros para la dirección. */
export function aBusqueda(consulta: Cambios): URLSearchParams {
  const params = aPeticion(consulta);
  if (params.size === 0) params.set("estado", TODOS);
  return params;
}

/** `2026-12-16` → `16/12/2026`. */
export const fecha = (dia: string | null) => dia?.split("-").reverse().join("/") ?? "";
