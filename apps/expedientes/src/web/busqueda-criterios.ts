import {
  type CriteriosBusqueda,
  OPCIONES_E2E,
  OPCIONES_PECAL,
  OPCIONES_POSTAGEDO,
} from "../shared/busqueda";
import { estadoTexto } from "./etiquetas";

/**
 * Los 15 criterios del legacy en el orden de la URL. Ausente = «Todos», salvo Ámbito y Post-AGEDO,
 * que abren con el valor del legacy (DEFENSA / Sólo); ahí «Todos» se escribe vacío (`?ambito=`).
 */
export const DEFECTOS: CriteriosBusqueda = { ambito: "DEFENSA", postagedo: "solo" };

const TEXTOS = [
  "estado",
  "contratista",
  "seguridad",
  "ambito",
  "codigo",
  "tecnico",
  "calidad",
  "comercial",
  "jp",
  "rac",
] as const;

const tiene = (clave: keyof CriteriosBusqueda) => clave in DEFECTOS;
const enumDe = <T extends string>(valores: readonly T[], v: string | null): T | undefined =>
  valores.find((x) => x === v);

/** Los criterios vigentes según la dirección: lo que falta es «Todos», salvo los valores por defecto. */
export function leerCriterios(params: URLSearchParams): CriteriosBusqueda {
  const criterios: CriteriosBusqueda = {};
  const q = params.get("q")?.trim();
  if (q) criterios.q = q;
  for (const clave of TEXTOS) {
    const valor = params.get(clave)?.trim();
    if (valor) criterios[clave] = valor;
    else if (!params.has(clave) && tiene(clave)) criterios[clave] = DEFECTOS[clave];
  }
  const idexp = params.get("idexp")?.trim() ?? "";
  if (/^\d+$/.test(idexp) && Number(idexp) > 0) criterios.idexp = Number(idexp);
  const pecal = enumDe(OPCIONES_PECAL, params.get("pecal"));
  if (pecal) criterios.pecal = pecal;
  const e2e = enumDe(OPCIONES_E2E, params.get("e2e"));
  if (e2e) criterios.e2e = e2e;
  const post = enumDe(OPCIONES_POSTAGEDO, params.get("postagedo"));
  if (post) criterios.postagedo = post;
  else if (params.get("postagedo") !== "") criterios.postagedo = DEFECTOS.postagedo;
  return criterios;
}

/** Los criterios como dirección del navegador: sin los valores por defecto, con «Todos» explícito donde hay uno. */
export function escribirUrl(criterios: CriteriosBusqueda): URLSearchParams {
  const params = new URLSearchParams();
  const poner = (clave: keyof CriteriosBusqueda) => {
    const valor = criterios[clave];
    if (valor === undefined || valor === "") {
      if (tiene(clave)) params.set(clave, "");
    } else if (valor !== DEFECTOS[clave]) {
      params.set(clave, String(valor));
    }
  };
  for (const clave of CLAVES) poner(clave);
  return params;
}

/** Los criterios para la API: solo los que filtran (los contratos del servidor no conocen los valores por defecto). */
export function escribirApi(criterios: CriteriosBusqueda): URLSearchParams {
  const params = new URLSearchParams();
  for (const clave of CLAVES) {
    const valor = criterios[clave];
    if (valor !== undefined && valor !== "") params.set(clave, String(valor));
  }
  return params;
}

const CLAVES = [
  "q",
  "estado",
  "contratista",
  "pecal",
  "seguridad",
  "ambito",
  "codigo",
  "idexp",
  "tecnico",
  "calidad",
  "comercial",
  "jp",
  "rac",
  "postagedo",
  "e2e",
] as const satisfies readonly (keyof CriteriosBusqueda)[];

export type ClaveCriterio = (typeof CLAVES)[number];

/** Los 15 criterios en blanco («Todos»), lo que deja «Quitar todos». */
export const TODOS: CriteriosBusqueda = {};

/** «Limpiar» del legacy: Ámbito = DEFENSA y Post-AGEDO = Sólo. */
export const limpiar = (): CriteriosBusqueda => ({ ...DEFECTOS });

export const ETIQUETA: Record<ClaveCriterio, string> = {
  q: "Palabra clave",
  estado: "Estado",
  contratista: "Contratista",
  pecal: "PECAL",
  seguridad: "Seguridad",
  ambito: "Ámbito",
  codigo: "Nº Exp",
  idexp: "IDExp",
  tecnico: "Técnico de seguridad",
  calidad: "Calidad",
  comercial: "Comercial",
  jp: "Jefe de proyecto",
  rac: "RAC",
  postagedo: "Post-AGEDO",
  e2e: "Enlazado a E2E",
};

const VALOR_PECAL = { con: "Con PECAL", sin: "Sin PECAL" } as const;
const VALOR_POSTAGEDO = { no: "No", solo: "Sólo" } as const;
const VALOR_E2E = { si: "Sí", no: "No" } as const;

export type Activo = { clave: ClaveCriterio; etiqueta: string; valor: string };

/**
 * Un elemento por criterio que filtra, incluidos los valores por defecto (el legacy los muestra activos).
 * «Post AGEDO» no cuenta para quien no puede elegirlo.
 */
export function criteriosActivos(criterios: CriteriosBusqueda, esAdmin: boolean): Activo[] {
  const activos: Activo[] = [];
  for (const clave of CLAVES) {
    if (clave === "postagedo" && !esAdmin) continue;
    const valor = criterios[clave];
    if (valor === undefined || valor === "") continue;
    const texto =
      clave === "q"
        ? `«${valor}»`
        : clave === "estado"
          ? estadoTexto(String(valor))
          : clave === "pecal"
            ? VALOR_PECAL[criterios.pecal ?? "con"]
            : clave === "postagedo"
              ? VALOR_POSTAGEDO[criterios.postagedo ?? "solo"]
              : clave === "e2e"
                ? VALOR_E2E[criterios.e2e ?? "si"]
                : String(valor);
    activos.push({ clave, etiqueta: ETIQUETA[clave], valor: texto });
  }
  return activos;
}
