import type { Me } from "../shared/auth.js";
import {
  APLICACIONES_CON_RESUMEN_REAL,
  type Resumen,
  type ResumenApp,
  type ResumenReal,
} from "../shared/resumen.js";

export type Totales = {
  pendientes: number;
  urgentes: number;
  /** Claves de las aplicaciones cuyos contadores no están disponibles. */
  noDisponibles: string[];
};

/** Destacados que muestra cada tarjeta del inicio. */
export const DESTACADOS_POR_TARJETA = 2;

export function totales(resumen: Resumen): Totales {
  const t: Totales = { pendientes: 0, urgentes: 0, noDisponibles: [] };
  for (const app of resumen.aplicaciones) {
    if (app.estado === "no_disponible") {
      t.noDisponibles.push(app.clave);
    } else {
      t.pendientes += app.contadores.pendientes;
      t.urgentes += app.contadores.urgentes;
    }
  }
  return t;
}

/**
 * Orden de las tarjetas del inicio: más urgentes primero, después más pendientes y al final las
 * no disponibles. Los empates y la carga conservan el orden asignado. No modifica `apps`.
 */
export function ordenarPorUrgencia<T extends { clave: string }>(
  apps: readonly T[],
  resumen: Resumen | undefined,
): T[] {
  const peso = (clave: string): [number, number, number] => {
    const r = porClave(resumen, clave);
    if (!r) return [0, 0, 0];
    if (r.estado === "no_disponible") return [1, 0, 0];
    return [0, -r.contadores.urgentes, -r.contadores.pendientes];
  };
  return [...apps].sort((a, b) => {
    const [pa, pb] = [peso(a.clave), peso(b.clave)];
    return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
  });
}

export function porClave(resumen: Resumen | undefined, clave: string): ResumenApp | undefined {
  return resumen?.aplicaciones.find((a) => a.clave === clave);
}

const hora = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });

export const horaDe = (iso: string) => hora.format(new Date(iso));

export function minutosDesde(iso: string, referencia: string): number {
  return Math.max(0, Math.round((Date.parse(referencia) - Date.parse(iso)) / 60_000));
}

/** "hoy 08:41" o "ayer 17:52" respecto a la referencia; con fecha completa si es más antiguo. */
export function diaRelativo(iso: string, referencia: string): string {
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((dia(new Date(referencia)) - dia(new Date(iso))) / 86_400_000);
  if (dias === 0) return `hoy ${horaDe(iso)}`;
  if (dias === 1) return `ayer ${horaDe(iso)}`;
  return `${new Date(iso).toLocaleDateString("es-ES")} ${horaDe(iso)}`;
}

/** Una aplicación cuyos totales se leen de verdad, con la dirección a la que se le pregunta. */
export type AplicacionReal = { clave: string; ruta: string; etiqueta: string };

/**
 * Las aplicaciones de la persona (la vista, durante «Ver como») que se leen de verdad: las de la lista, solo si puede
 * abrirlas y tienen web. Una aplicación a la que no puede entrar no se pregunta: cada pregunta dejaría un rechazo.
 */
export function aplicacionesReales({ aplicaciones }: Pick<Me, "aplicaciones">): AplicacionReal[] {
  return APLICACIONES_CON_RESUMEN_REAL.filter((real) =>
    aplicaciones.some((a) => a.clave === real.clave && a.url !== null),
  ).map(({ clave, ruta, etiqueta }) => ({ clave, ruta, etiqueta }));
}

/** Cómo va la lectura de una aplicación real: se lee, se ha leído o ha fallado. Nunca hay un valor de ejemplo. */
export type Lectura =
  | { estado: "cargando" }
  | { estado: "ok"; datos: ResumenReal }
  | { estado: "error" };
/** Por clave de aplicación; solo están las que se leen de verdad. */
export type Lecturas = Readonly<Record<string, Lectura>>;

/** De la consulta de una aplicación a su lectura. Un fallo no enseña el número anterior como si fuera de ahora. */
export function lecturaDeConsulta(consulta: {
  data: ResumenReal | undefined;
  isError: boolean;
  isFetching: boolean;
}): Lectura {
  if (consulta.isError) return consulta.isFetching ? { estado: "cargando" } : { estado: "error" };
  if (consulta.data) {
    return { estado: "ok", datos: consulta.data };
  }
  return { estado: "cargando" };
}

/** Las lecturas como un resumen, para reutilizar los totales y el orden: no entra ningún dato de ejemplo. */
export function resumenDeLecturas(lecturas: Lecturas, ahora: string): Resumen {
  return {
    generadoEn: ahora,
    aplicaciones: Object.entries(lecturas).flatMap(([clave, lectura]): ResumenApp[] => {
      if (lectura.estado === "cargando") return [];
      if (lectura.estado === "error") {
        return [{ clave, estado: "no_disponible", ultimaLectura: null, destacados: [] }];
      }
      return [
        {
          clave,
          estado: "fresco",
          actualizadoEn: ahora,
          destacados: [],
          contadores: { ...lectura.datos, etiqueta: "" },
        },
      ];
    }),
  };
}

/**
 * El orden de las tarjetas del inicio: más urgentes primero según lo leído de verdad. Los números de ejemplo no
 * cuentan, y una aplicación que falla o aún se lee conserva su sitio: que una tarjeta salte al fallar o al reintentar
 * mueve el botón de debajo del dedo.
 */
export function ordenDeInicio<T extends { clave: string }>(
  apps: readonly T[],
  lecturas: Lecturas,
  ahora: string,
): T[] {
  const resumen = resumenDeLecturas(lecturas, ahora);
  return ordenarPorUrgencia(apps, {
    ...resumen,
    aplicaciones: resumen.aplicaciones.filter((a) => a.estado !== "no_disponible"),
  });
}

export type TotalesReales = {
  pendientes: number;
  urgentes: number;
  /** Cuántas aplicaciones aportan a la suma. */
  aplicaciones: number;
  /** Las que han fallado y no cuentan. */
  sinContar: string[];
};

/** La suma de lo leído de verdad; `undefined` si no se ha leído nada: ni un cero. */
export function totalesReales(lecturas: Lecturas): TotalesReales | undefined {
  const resumen = resumenDeLecturas(lecturas, "");
  const aplicaciones = resumen.aplicaciones.filter((a) => a.estado === "fresco").length;
  if (aplicaciones === 0) return undefined;
  const { pendientes, urgentes, noDisponibles } = totales(resumen);
  return { pendientes, urgentes, aplicaciones, sinContar: noDisponibles };
}
