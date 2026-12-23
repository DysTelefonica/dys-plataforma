import type { Resumen, ResumenApp } from "../shared/resumen.js";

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
