import type { Resumen, ResumenApp } from "../shared/resumen";

export type Totales = {
  pendientes: number;
  urgentes: number;
  /** Claves de las aplicaciones cuyos contadores no están disponibles. */
  noDisponibles: string[];
};

export const MAX_ATENCION = 5;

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

/** Destacados de todas las aplicaciones, primero los de urgencia alta, con su aplicación. */
export function paraAtencion(resumen: Resumen, nombres: Map<string, string>) {
  const todos = resumen.aplicaciones.flatMap((app) =>
    app.destacados.map((d) => ({
      ...d,
      clave: app.clave,
      aplicacion: nombres.get(app.clave) ?? app.clave,
    })),
  );
  const orden = { alta: 0, media: 1 } as const;
  return todos.sort((a, b) => orden[a.urgencia] - orden[b.urgencia]).slice(0, MAX_ATENCION);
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
